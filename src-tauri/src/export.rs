use super::*;
use std::{
    io::Write,
    process::{Child, Stdio},
};
#[derive(Default)]
pub struct Job(Mutex<Option<Movie>>);
struct Movie {
    child: Child,
    errors: Option<std::thread::JoinHandle<String>>,
    path: PathBuf,
    temp: PathBuf,
    size: usize,
    new_only: bool,
}
impl Movie {
    fn problem(&mut self) -> String {
        drop(self.child.stdin.take());
        let status = self.child.wait().map(|v| v.to_string()).unwrap_or_else(err);
        let log = self
            .errors
            .take()
            .and_then(|e| e.join().ok())
            .unwrap_or_default();
        format!("Encoding failed ({status}). {log}")
    }
}
impl Drop for Movie {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = fs::remove_file(&self.temp);
    }
}
#[derive(serde::Deserialize)]
pub struct Sound {
    file: String,
    start: f64,
    offset: f64,
    duration: f64,
    gain: f64,
    pan: f64,
    fade: f64,
}
#[tauri::command]
pub async fn begin(
    app: AppHandle,
    s: State<'_, Studio>,
    job: State<'_, Job>,
    name: String,
    ticket: Option<String>,
    width: u32,
    height: u32,
    fps: u32,
    frames: u32,
    sounds: Vec<Sound>,
) -> Result<bool> {
    if !matches!(width, 720 | 1080 | 1280 | 1920 | 2160 | 3840)
        || !matches!(height, 720 | 1080 | 1280 | 1920 | 2160 | 3840)
        || width * height > 8294400
        || !matches!(fps, 24 | 30 | 60)
        || frames == 0
        || sounds.len() > 256
    {
        return Err("Unsupported render settings".into());
    }
    let new_only = ticket.is_some();
    let path = if let Some(ticket) = ticket {
        agent::authorized(&app, &ticket, "export")?
    } else {
        let Some(path) = media::output(&app, "mp4", &name)? else {
            return Ok(false);
        };
        path
    };
    let temp = path.with_extension(format!("{}.mp4", id()));
    let mut cmd = media::tool("ffmpeg")?;
    cmd.args([
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "-s",
        &format!("{width}x{height}"),
        "-r",
        &fps.to_string(),
        "-i",
        "pipe:0",
    ]);
    let mut filter = String::new();
    let mut inputs = String::new();
    for (n, a) in sounds.iter().enumerate() {
        let i = n + 1;
        cmd.args([
            "-protocol_whitelist",
            "file",
            "-ss",
            &a.offset.max(0.).to_string(),
            "-t",
            &a.duration.max(0.001).to_string(),
            "-i",
        ])
        .arg(s.asset(&a.file)?);
        let delay = (a.start * 1000.) as u64;
        let (l, r) = ((1. - a.pan).clamp(0., 1.), (1. + a.pan).clamp(0., 1.));
        let gain = a.gain.clamp(0., 2.);
        filter.push_str(&format!("[{i}:a]aresample=48000,aformat=channel_layouts=stereo,pan=stereo|c0={l}*c0|c1={r}*c1,volume={gain},"));
        if a.fade > 0. {
            let f = a.fade.min(a.duration * 0.5);
            let out = a.duration - f;
            filter.push_str(&format!("afade=t=in:d={f},afade=t=out:st={out}:d={f},"))
        }
        filter.push_str(&format!("adelay={delay}|{delay}[a{i}];"));
        inputs.push_str(&format!("[a{i}]"));
    }
    if !sounds.is_empty() {
        // A slow VideoToolbox encode can let unlimited audio padding outrun
        // the video stream. Bound the mix to the exact rendered frame count.
        let samples = u64::from(frames) * 48000 / u64::from(fps);
        filter.push_str(&format!(
            "{inputs}amix=inputs={}:normalize=0,apad=whole_len={samples},atrim=end_sample={samples}[out]",
            sounds.len()
        ));
        cmd.args([
            "-filter_complex",
            &filter,
            "-map",
            "0:v",
            "-map",
            "[out]",
            "-c:a",
            "aac",
            "-b:a",
            "320k",
            "-ar",
            "48000",
        ]);
    }
    let mut lock = job.0.lock().map_err(err)?;
    if lock.is_some() {
        return Err("Export in progress".into());
    }
    let mut child = cmd
        .args([
            "-c:v",
            "h264_videotoolbox",
            "-allow_sw",
            "1",
            "-q:v",
            "65",
            "-profile:v",
            "high",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
        ])
        .arg(&temp)
        .stdin(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(err)?;
    let stderr = child.stderr.take().unwrap();
    let errors = Some(std::thread::spawn(move || {
        use std::io::{BufRead, BufReader};
        let mut lines = Vec::new();
        for line in BufReader::new(stderr).lines().map_while(|v| v.ok()) {
            if lines.len() < 6 {
                lines.push(line.chars().take(200).collect::<String>());
            }
        }
        lines.join(" ")
    }));
    *lock = Some(Movie {
        errors,
        child,
        path,
        temp,
        new_only,
        size: (width * height * 4) as usize,
    });
    Ok(true)
}
pub async fn frame(AxState(app): AxState<AppHandle>, data: axum::body::Bytes) -> Response {
    let status = tauri::async_runtime::spawn_blocking(move || {
        let job = app.state::<Job>();
        let Ok(mut guard) = job.0.lock() else {
            return Status::INTERNAL_SERVER_ERROR.into_response();
        };
        let Some(movie) = guard.as_mut() else {
            return Status::CONFLICT.into_response();
        };
        if data.len() != movie.size {
            return Status::BAD_REQUEST.into_response();
        }
        if movie
            .child
            .stdin
            .as_mut()
            .is_some_and(|input| input.write_all(&data).is_ok())
        {
            Status::OK.into_response()
        } else {
            return (Status::INTERNAL_SERVER_ERROR, movie.problem()).into_response();
        }
    })
    .await
    .unwrap_or_else(|_| Status::INTERNAL_SERVER_ERROR.into_response());
    let mut res = status.into_response();
    if cfg!(debug_assertions) {
        res.headers_mut().insert(
            header::ACCESS_CONTROL_ALLOW_ORIGIN,
            "http://localhost:1420".parse().unwrap(),
        );
    }
    res
}
#[tauri::command]
pub async fn finish(job: State<'_, Job>) -> Result<String> {
    let mut movie = job
        .0
        .lock()
        .map_err(err)?
        .take()
        .ok_or("No active export")?;
    drop(movie.child.stdin.take());
    if !movie.child.wait().map_err(err)?.success() {
        return Err(movie.problem());
    }
    media::publish(&movie.temp, &movie.path, movie.new_only)?;
    Ok(movie.path.display().to_string())
}
#[tauri::command]
pub fn cancel(job: State<Job>) {
    if let Ok(mut j) = job.0.lock() {
        j.take();
    }
}
