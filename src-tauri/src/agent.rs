use super::*;
use std::{
    collections::HashMap,
    os::unix::fs::{FileTypeExt, PermissionsExt},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use tauri::Emitter;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{UnixListener, UnixStream},
    sync::oneshot,
};
struct RequestTicket {
    name: String,
    path: Option<PathBuf>,
    reply: oneshot::Sender<Value>,
}
#[derive(Default)]
pub struct Bridge {
    ready: AtomicBool,
    pending: Mutex<HashMap<String, RequestTicket>>,
}
#[tauri::command]
pub fn agent_ready(bridge: State<Bridge>) {
    bridge.ready.store(true, Ordering::Release);
}
#[tauri::command]
pub fn agent_reply(bridge: State<Bridge>, ticket: String, response: Value) -> Result<()> {
    let task = bridge
        .pending
        .lock()
        .map_err(err)?
        .remove(&ticket)
        .ok_or("Expired request")?;
    let _ = task.reply.send(response);
    Ok(())
}
pub fn authorized(app: &AppHandle, id: &str, operation: &str) -> Result<PathBuf> {
    let bridge = app.state::<Bridge>();
    let mut locked = bridge.pending.lock().map_err(err)?;
    let request = locked
        .get_mut(id)
        .filter(|r| r.name == operation)
        .ok_or("Invalid automation request")?;
    request.path.take().ok_or_else(|| "No approved path".into())
}
#[tauri::command]
pub fn agent_frame(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<()> {
    use std::io::Write;
    let id = request
        .headers()
        .get("x-vity-ticket")
        .and_then(|s| s.to_str().ok())
        .ok_or("Missing request")?;
    let path = authorized(&app, id, "frame")?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected image bytes".into());
    };
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Expected PNG".into());
    }
    fs::File::create_new(path)
        .and_then(|mut f| f.write_all(bytes))
        .map_err(err)
}
fn file_path(name: &str, args: &Value) -> Result<Option<PathBuf>> {
    let extension = match name {
        "import_media" => "",
        "backup" | "restore" => "vboard",
        "export" => "mp4",
        "frame" => "png",
        _ => return Ok(None),
    };
    let path = PathBuf::from(args["path"].as_str().ok_or("Missing path")?);
    if !path.is_absolute() {
        return Err("Use an absolute path".into());
    }
    if !extension.is_empty() && !path.extension().is_some_and(|e| e == extension) {
        return Err(format!("Use a .{extension} file"));
    }
    if matches!(name, "import_media" | "restore") {
        if !path.is_file() {
            return Err("Input file not found".into());
        }
    } else if path.symlink_metadata().is_ok() || !path.parent().is_some_and(|p| p.is_dir()) {
        return Err("Choose a new filename in an existing folder".into());
    }
    Ok(Some(path))
}
async fn dispatch(app: AppHandle, buf: Vec<u8>) -> Result<Value> {
    let req: Value = serde_json::from_slice(&buf).map_err(err)?;
    let name = req["name"].as_str().ok_or("Missing command")?.to_owned();
    let args = &req["args"];
    let path = file_path(&name, args)?;
    let bridge = app.state::<Bridge>();
    for _ in 0..150 {
        if bridge.ready.load(Ordering::Acquire) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await
    }
    if !bridge.ready.load(Ordering::Acquire) {
        return Err("Editor is not ready".into());
    }
    let ticket = id();
    let (tx, rx) = oneshot::channel();
    bridge.pending.lock().map_err(err)?.insert(
        ticket.clone(),
        RequestTicket {
            name: name.clone(),
            path,
            reply: tx,
        },
    );
    let sent = app.emit_to(
        "main",
        "agent-request",
        json!({"ticket":ticket,"name":name,"args":args}),
    );
    let limit = if matches!(name.as_str(), "export" | "install_cohere" | "transcribe") {
        21590
    } else {
        120
    };
    let result = match sent {
        Ok(()) => tokio::time::timeout(Duration::from_secs(limit), rx)
            .await
            .map_err(err)
            .and_then(|v| v.map_err(err)),
        Err(e) => Err(err(e)),
    };
    bridge.pending.lock().map_err(err)?.remove(&ticket);
    result
}
async fn handle(app: AppHandle, mut stream: UnixStream) {
    let mut data = Vec::new();
    let res = match tokio::time::timeout(
        Duration::from_secs(10),
        (&mut stream).take(32_000_001).read_to_end(&mut data),
    )
    .await
    {
        Ok(Ok(n)) if n <= 32_000_000 => dispatch(app, data).await,
        _ => Err("Invalid request or payload over 32 MB".into()),
    };
    let response = res.unwrap_or_else(|e| json!({"error":e}));
    let _ = stream.write_all(response.to_string().as_bytes()).await;
}
pub fn start(app: AppHandle) -> std::io::Result<()> {
    let dir = app.state::<Studio>().dir.join("agent");
    fs::create_dir_all(&dir)?;
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o700))?;
    let path = dir.join("v2.sock");
    if path
        .symlink_metadata()
        .is_ok_and(|m| m.file_type().is_socket())
    {
        if std::os::unix::net::UnixStream::connect(&path).is_ok() {
            return Ok(());
        }
        fs::remove_file(&path)?;
    }
    let std_listener = std::os::unix::net::UnixListener::bind(&path)?;
    fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
    std_listener.set_nonblocking(true)?;
    tauri::async_runtime::spawn(async move {
        let Ok(listener) = UnixListener::from_std(std_listener) else {
            return;
        };
        let slots = std::sync::Arc::new(tokio::sync::Semaphore::new(12));
        while let Ok((stream, _)) = listener.accept().await {
            let Ok(slot) = slots.clone().try_acquire_owned() else {
                continue;
            };
            let owner = app.clone();
            tokio::spawn(async move {
                let _permit = slot;
                handle(owner, stream).await;
            });
        }
    });
    Ok(())
}
#[test]
fn paths() {
    assert!(file_path("export", &json!({"path":"foo.mp4"})).is_err());
    assert!(file_path("backup", &json!({"path":"/tmp/unsafe.exe"})).is_err());
    assert!(file_path("frame", &json!({"path":"/tmp/render.png"})).is_ok());
}
