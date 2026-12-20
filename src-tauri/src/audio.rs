use super::*;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
    mpsc,
};
use tauri::ipc::Channel;
type Recording = (mpsc::Sender<()>, std::thread::JoinHandle<Result<Value>>);
#[derive(Default)]
pub struct Capture(Mutex<Option<Recording>>);
#[derive(Default)]
pub struct Speech(Arc<AtomicBool>, AtomicBool);
fn spec(channels: u16, sample_rate: u32) -> hound::WavSpec {
    hound::WavSpec {
        channels,
        sample_rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    }
}
pub fn effects(dir: &std::path::Path) -> Result<Vec<Value>> {
    let mut list = vec![];
    for (i, name) in [
        "Glass chime",
        "Soft pop",
        "Sweep",
        "Typewriter",
        "Radar",
        "Low impact",
    ]
    .iter()
    .enumerate()
    {
        let key = format!("00000000-0000-4000-8000-{i:012}.wav");
        let path = dir.join(&key);
        let len = [1.6, 0.32, 1., 0.16, 1.2, 1.8][i];
        if !path.exists() {
            let mut w = hound::WavWriter::create(path, spec(1, 48000)).map_err(err)?;
            let mut seed = 327u32;
            for n in 0..(48000. * len) as usize {
                let t = n as f32 / 48000.;
                let tau = t * std::f32::consts::TAU;
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                let noise = seed as f32 / u32::MAX as f32 * 2. - 1.;
                let x = match i {
                    0 => ((tau * 880.).sin() + 0.42 * (tau * 1320.).sin()) * (-3.8 * t).exp(),
                    1 => (tau * (330. + 1300. * t)).sin() * (-20. * t).exp(),
                    2 => {
                        ((tau * (100. + 520. * t)).sin() * 0.4 + noise * 0.17)
                            * (t * 3.14159).sin().powi(4)
                    }
                    3 => (noise + (tau * 1680.).sin() * 0.35) * (-56. * t).exp(),
                    4 => (tau * 1140.).sin() * (-10. * (t % 0.4)).exp(),
                    _ => {
                        ((tau * (44. + 90. * (-10. * t).exp())).sin() + noise * 0.08)
                            * (-3. * t).exp()
                    }
                };
                w.write_sample((x * 18000.) as i16).map_err(err)?;
            }
            w.finalize().map_err(err)?;
        }
        list.push(json!({"key":key,"name":name,"kind":"audio","sound":true,"length":len}));
    }
    Ok(list)
}
#[tauri::command]
pub async fn record(
    s: State<'_, Studio>,
    capture: State<'_, Capture>,
    meter: Channel<Vec<f32>>,
) -> Result<()> {
    let mut state = capture.0.lock().map_err(err)?;
    if state.is_some() {
        return Err("Recording already active".into());
    }
    let key = format!("{}.wav", id());
    let path = s.asset(&key)?;
    let (stop, rx) = mpsc::channel();
    let (ready, started) = mpsc::channel();
    let worker = std::thread::spawn(move || {
        let input = cpal::default_host()
            .default_input_device()
            .ok_or("No microphone found")?;
        let cfg: cpal::StreamConfig = input.default_input_config().map_err(err)?.into();
        let ch = cfg.channels as usize;
        let rate = cfg.sample_rate.0;
        let mut w = hound::WavWriter::create(path, spec(ch as u16, rate)).map_err(err)?;
        let (tx, samples) = mpsc::sync_channel::<Vec<f32>>(128);
        let stream = input
            .build_input_stream(
                &cfg,
                move |data: &[f32], _| {
                    let _ = tx.try_send(data.to_vec());
                },
                |e| eprintln!("{e}"),
                None,
            )
            .map_err(err)?;
        stream.play().map_err(err)?;
        let _ = ready.send(());
        let mut count = 0usize;
        let mut peak = [0f32; 2];
        while rx.try_recv() == Err(mpsc::TryRecvError::Empty) {
            if let Ok(data) = samples.recv_timeout(std::time::Duration::from_millis(50)) {
                for v in data {
                    let k = (count % ch).min(1);
                    peak[k] = peak[k].max(v.abs());
                    w.write_sample((v * 32767.) as i16).map_err(err)?;
                    count += 1;
                    if count % (rate as usize * ch / 60) == 0 {
                        let _ = meter.send(vec![peak[0], peak[if ch == 1 { 0 } else { 1 }]]);
                        peak = [0.; 2];
                    }
                }
            }
        }
        drop(stream);
        w.finalize().map_err(err)?;
        if count == 0 {
            return Err("No audio captured. Check microphone access in System Settings.".into());
        }
        Ok(
            json!({"key":key,"name":"Voiceover","kind":"audio","sound":true,"length":count as f64/(rate as usize*ch)as f64}),
        )
    });
    if started.recv().is_err() {
        return Err(worker.join().map_err(|_| "Recorder failed")?.unwrap_err());
    }
    *state = Some((stop, worker));
    Ok(())
}
#[tauri::command]
pub async fn stop(capture: State<'_, Capture>) -> Result<Value> {
    let (tx, worker) = capture
        .0
        .lock()
        .map_err(err)?
        .take()
        .ok_or("No recording")?;
    let _ = tx.send(());
    worker
        .join()
        .map_err(|_| "Recording stopped unexpectedly")?
}
#[tauri::command]
pub fn cancel_speech(speech: State<Speech>) {
    speech.0.store(true, Ordering::Relaxed)
}
#[tauri::command]
pub async fn transcribe(
    s: State<'_, Studio>,
    speech: State<'_, Speech>,
    file: String,
    engine: Option<String>,
    language: Option<String>,
    mode: Option<String>,
    offset: f64,
    duration: f64,
    progress: Channel<i32>,
) -> Result<Vec<Value>> {
    if speech.1.swap(true, Ordering::SeqCst) {
        return Err("Already transcribing".into());
    }
    speech.0.store(false, Ordering::Relaxed);
    let result = (|| {
        use whisper_rs::*;
        let audio = media::tool("ffmpeg")?
            .args([
                "-protocol_whitelist",
                "file",
                "-ss",
                &offset.to_string(),
                "-t",
                &duration.clamp(0.1, 3600.).to_string(),
                "-i",
            ])
            .arg(s.asset(&file)?)
            .args(["-ar", "16000", "-ac", "1", "-f", "f32le", "-"])
            .output()
            .map_err(err)?;
        if !audio.status.success() || audio.stdout.is_empty() {
            return Err("Could not decode this audio".into());
        }
        if engine.as_deref() == Some("cohere") {
            return nano::infer(
                &s,
                audio.stdout,
                language.as_deref().unwrap_or("auto"),
                mode.as_deref().unwrap_or("clean"),
                &speech.0,
                progress,
            );
        }
        if engine.as_deref().is_some_and(|e| e != "whisper") {
            return Err("Unsupported speech engine".into());
        }
        let buf = audio
            .stdout
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
            .collect::<Vec<_>>();
        unsafe extern "C" fn aborted(data: *mut std::ffi::c_void) -> bool {
            // The atomic belongs to the app-managed Speech state and outlives full().
            unsafe { (&*data.cast::<AtomicBool>()).load(Ordering::Relaxed) }
        }
        unsafe extern "C" fn report(
            _: *mut WhisperSysContext,
            _: *mut WhisperSysState,
            n: i32,
            data: *mut std::ffi::c_void,
        ) {
            // full() joins its workers before returning. The channel stays on this stack.
            let _ = unsafe { &*data.cast::<Channel<i32>>() }.send(n);
        }
        let infer = |gpu: bool| -> Result<WhisperState> {
            let mut options = WhisperContextParameters::default();
            options.use_gpu(gpu);
            let ctx = WhisperContext::new_with_params(s.resources.join("ggml-tiny.bin"), options)
                .map_err(err)?;
            let mut st = ctx.create_state().map_err(err)?;
            let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
            params.set_language(None);
            params.set_token_timestamps(true);
            params.set_split_on_word(true);
            params.set_max_len(38);
            params.set_print_progress(false);
            params.set_print_realtime(false);
            params.set_print_special(false);
            // Use explicit typed callback data. whisper-rs 0.16's safe abort helper
            // passes a boxed trait object to a trampoline expecting the closure type.
            unsafe {
                params.set_abort_callback(Some(aborted));
                params.set_abort_callback_user_data(Arc::as_ptr(&speech.0).cast_mut().cast());
                params.set_progress_callback(Some(report));
                params.set_progress_callback_user_data(
                    std::ptr::from_ref(&progress).cast_mut().cast(),
                );
            }
            st.full(params, &buf).map_err(err)?;
            Ok(st)
        };
        let st = infer(true).or_else(|_| {
            if speech.0.load(Ordering::Relaxed) {
                Err("Transcription canceled".into())
            } else {
                infer(false)
            }
        })?;
        if speech.0.load(Ordering::Relaxed) {
            return Err("Transcription canceled".into());
        }
        let mut out = vec![];
        for seg in st.as_iter() {
            let mut times = vec![];
            for i in 0..seg.n_tokens() {
                if let Some(tok) = seg.get_token(i) {
                    let t = tok.token_data().t0;
                    let word = tok.to_str_lossy().map_err(err)?;
                    if t >= 0
                        && !word.trim().is_empty()
                        && !word.starts_with("[_")
                        && (times.is_empty() || word.starts_with(' '))
                    {
                        times.push(((t - seg.start_timestamp()).max(0) as f64) / 100.);
                    }
                }
            }
            let text = seg.to_string().trim().to_owned();
            if !text.is_empty() {
                out.push(json!({"start":seg.start_timestamp()as f64/100.,"end":seg.end_timestamp()as f64/100.,"text":text,"times":times}));
            }
        }
        Ok(out)
    })();
    speech.1.store(false, Ordering::SeqCst);
    result
}
