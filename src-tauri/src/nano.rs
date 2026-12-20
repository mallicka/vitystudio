use super::*;
use std::{
    io::{BufRead, BufReader, Read, Write},
    process::{Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use tauri::ipc::Channel;
#[derive(Default)]
pub struct Install(AtomicBool);
const DIR: &str = "cohere-nano-v1";
fn ready(s: &Studio) -> bool {
    let dir = s.dir.join(DIR);
    dir.join("env/bin/python").is_file()
        && dir.join("model/ready").is_file()
        && dir
            .join("model/model.safetensors")
            .metadata()
            .is_ok_and(|f| f.len() == 912147414)
}
#[tauri::command]
pub fn engines(s: State<Studio>) -> Value {
    json!({"whisper":true,"cohere":ready(&s)})
}
fn run(cmd: &mut Command, stage: &str) -> Result<()> {
    let result = cmd.stdin(Stdio::null()).output().map_err(err)?;
    if !result.status.success() {
        let error = String::from_utf8_lossy(&result.stderr);
        let detail = error
            .lines()
            .rev()
            .find(|v| !v.trim().is_empty())
            .unwrap_or("Check your connection and disk space.");
        return Err(format!(
            "{stage} failed. {}",
            detail.chars().take(200).collect::<String>()
        ));
    }
    Ok(())
}
#[tauri::command]
pub async fn install_cohere(
    s: State<'_, Studio>,
    lock: State<'_, Install>,
    progress: Channel<String>,
) -> Result<()> {
    if ready(&s) {
        return Ok(());
    }
    if lock.0.swap(true, Ordering::SeqCst) {
        return Err("Installation is already running".into());
    }
    let root = s.dir.join(DIR);
    let resources = s.resources.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&root).map_err(err)?;
        let uv = std::env::current_exe().map_err(err)?.with_file_name("uv");
        let python = root.join("env/bin/python");
        let setup = || {
            let mut cmd = Command::new(&uv);
            cmd.current_dir(&root)
                .args(["--no-config", "--no-progress"])
                .env("UV_PYTHON_INSTALL_DIR", root.join("python"))
                .env("UV_CACHE_DIR", root.join("cache"))
                .env("UV_NO_MODIFY_PATH", "1");
            cmd
        };
        let _ = progress.send("Preparing a private Python runtime…".into());
        if !python.is_file() {
            run(
                setup().args(["venv", "--python", "3.13", "--managed-python", "env"]),
                "Python installation",
            )?;
        }
        let _ = progress.send("Installing the speech libraries…".into());
        run(
            setup()
                .args(["pip", "sync", "--only-binary", ":all:", "--python"])
                .arg(&python)
                .arg(resources.join("nano-requirements.txt")),
            "Runtime installation",
        )?;
        let _ = progress.send("Downloading and checking the 912 MB model…".into());
        run(
            Command::new(python)
                .arg("-I")
                .arg(resources.join("nano.py"))
                .arg("install")
                .arg(root.join("model")),
            "Model installation",
        )
    })
    .await
    .map_err(err);
    lock.0.store(false, Ordering::SeqCst);
    result?
}
pub fn infer(
    s: &Studio,
    raw: Vec<u8>,
    language: &str,
    mode: &str,
    cancel: &AtomicBool,
    progress: Channel<i32>,
) -> Result<Vec<Value>> {
    if !ready(s) {
        return Err("Install Cohere Nano from Captions first.".into());
    }
    if ![
        "auto", "ar", "de", "el", "en", "es", "fr", "it", "ja", "ko", "nl", "pl", "pt", "vi", "zh",
    ]
    .contains(&language)
        || !matches!(mode, "clean" | "verbatim")
    {
        return Err("Unsupported language or mode".into());
    }
    let dir = s.dir.join(DIR);
    let mut child = Command::new(dir.join("env/bin/python"))
        .arg("-I")
        .arg(s.resources.join("nano.py"))
        .arg("run")
        .arg(dir.join("model"))
        .args([language, mode])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(err)?;
    let mut stdin = child.stdin.take().unwrap();
    let stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    let writer = std::thread::spawn(move || stdin.write_all(&raw));
    let logs = std::thread::spawn(move || {
        let mut log = String::new();
        let _ = stderr.read_to_string(&mut log);
        log
    });
    let output = std::thread::spawn(move || {
        let mut segments = None;
        for line in BufReader::new(stdout).lines().map_while(|l| l.ok()) {
            if let Ok(v) = serde_json::from_str::<Value>(&line) {
                if let Some(n) = v["progress"].as_i64() {
                    let _ = progress.send(n as i32);
                }
                if let Some(items) = v["segments"].as_array() {
                    segments = Some(items.clone())
                }
            }
        }
        segments
    });
    while child.try_wait().map_err(err)?.is_none() {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let status = child.wait().map_err(err)?;
    let _ = writer.join();
    let log = logs.join().unwrap_or_default();
    let items = output.join().map_err(|_| "Cohere worker stopped")?;
    if cancel.load(Ordering::Relaxed) {
        return Err("Transcription canceled".into());
    }
    if !status.success() {
        return Err(format!(
            "Cohere failed. {}",
            log.lines()
                .last()
                .unwrap_or("Check available memory.")
                .chars()
                .take(170)
                .collect::<String>()
        ));
    }
    items.ok_or_else(|| "Model did not return a transcript".into())
}
