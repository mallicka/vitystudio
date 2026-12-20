mod agent;
mod audio;
mod export;
mod media;
mod menu;
mod nano;
use axum::{
    Router,
    body::Body,
    extract::{DefaultBodyLimit, Path, Request, State as AxState},
    http::{StatusCode as Status, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde_json::{Value, json};
use std::{fs, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager, State, WebviewWindowBuilder};
use tower_http::services::ServeFile;
use uuid::Uuid;
type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn id() -> String {
    Uuid::new_v4().to_string()
}
struct Studio {
    dir: PathBuf,
    resources: PathBuf,
    base: String,
    write: Mutex<()>,
}
impl Studio {
    fn asset(&self, key: &str) -> Result<PathBuf> {
        let (uid, ext) = key.split_once('.').ok_or("Invalid asset")?;
        if !valid(uid) || !media::TYPES.contains(&ext) {
            return Err("Unknown media type".into());
        }
        Ok(self.dir.join("media").join(key))
    }
}
fn valid(s: &str) -> bool {
    s.len() == 36 && Uuid::parse_str(s).is_ok()
}
fn is_project(path: &std::path::Path) -> bool {
    path.extension().is_some_and(|e| e == "json")
        && path.file_stem().and_then(|s| s.to_str()).is_some_and(valid)
}
#[tauri::command]
async fn bootstrap(s: State<'_, Studio>) -> Result<Value> {
    let mut list = Vec::new();
    for f in fs::read_dir(&s.dir).map_err(err)?.flatten() {
        let path = f.path();
        if is_project(&path)
            && let Ok(raw) = fs::read(&path)
            && let Ok(p) = serde_json::from_slice::<Value>(&raw)
        {
            list.push(p)
        }
    }
    Ok(json!({"base":s.base,"projects":list,"effects":audio::effects(&s.dir.join("media"))?}))
}
#[tauri::command]
async fn save(s: State<'_, Studio>, project: Value) -> Result<()> {
    let uid = project["id"]
        .as_str()
        .filter(|v| valid(v))
        .ok_or("Invalid project id")?;
    let data = serde_json::to_vec(&project).map_err(err)?;
    if data.len() > 32_000_000 {
        return Err("Project exceeds 32 MB".into());
    }
    let _lock = s.write.lock().map_err(err)?;
    let dest = s.dir.join(format!("{uid}.json"));
    let temp = dest.with_extension("part");
    fs::write(&temp, data).map_err(err)?;
    fs::rename(temp, dest).map_err(err)
}
fn search(db: &std::path::Path, q: &str, offset: usize) -> Result<Vec<(String, String)>> {
    let conn =
        rusqlite::Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(err)?;
    let query = q
        .split(|x: char| !x.is_alphanumeric())
        .filter(|x| !x.is_empty())
        .take(8)
        .map(|x| format!("\"{x}\"*"))
        .collect::<Vec<_>>()
        .join(" ");
    let sql = if query.is_empty() {
        "SELECT name,paths FROM props WHERE ?1='' ORDER BY rowid LIMIT 48 OFFSET ?2"
    } else {
        "SELECT name,paths FROM props WHERE props MATCH ?1 ORDER BY rank LIMIT 48 OFFSET ?2"
    };
    let mut st = conn.prepare(sql).map_err(err)?;
    st.query_map(rusqlite::params![query, offset], |r| {
        Ok((r.get(0)?, r.get(1)?))
    })
    .map_err(err)?
    .collect::<rusqlite::Result<_>>()
    .map_err(err)
}
#[tauri::command]
async fn catalog(s: State<'_, Studio>, q: String, offset: usize) -> Result<Vec<(String, String)>> {
    search(&s.resources.join("catalog.db"), &q, offset)
}
async fn stream(
    AxState(app): AxState<AppHandle>,
    Path(key): Path<String>,
    req: Request,
) -> Response {
    let Ok(path) = app.state::<Studio>().asset(&key) else {
        return Status::NOT_FOUND.into_response();
    };
    let mut res = ServeFile::new(path)
        .try_call(req)
        .await
        .map_err(|_| Status::NOT_FOUND)
        .into_response();
    res.headers_mut().insert(
        header::CACHE_CONTROL,
        "private, max-age=3600".parse().unwrap(),
    );
    res.headers_mut()
        .insert(header::X_CONTENT_TYPE_OPTIONS, "nosniff".parse().unwrap());
    if cfg!(debug_assertions) {
        res.headers_mut().insert(
            header::ACCESS_CONTROL_ALLOW_ORIGIN,
            "http://localhost:1420".parse().unwrap(),
        );
    }
    res
}
async fn frontend(AxState(app): AxState<AppHandle>, req: Request) -> Response {
    let path = req.uri().path();
    if cfg!(debug_assertions)
        || !(path == "/" || path.starts_with("/assets/"))
        || path.contains("..")
    {
        return Status::NOT_FOUND.into_response();
    }
    let Some(asset) = app.asset_resolver().get(path.into()) else {
        return Status::NOT_FOUND.into_response();
    };
    Response::builder().header(header::CONTENT_TYPE,asset.mime_type)
 .header("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' ipc: http://ipc.localhost; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
 .body(Body::from(asset.bytes)).unwrap()
}
pub fn run() {
    tauri::Builder::default()
 .plugin(tauri_plugin_dialog::init())
 .plugin(tauri_plugin_window_state::Builder::default().build())
 .manage(agent::Bridge::default()).manage(nano::Install::default()).manage(export::Job::default()).manage(audio::Capture::default()).manage(audio::Speech::default())
 .menu(menu::build)
 .on_menu_event(|app,e|{ use tauri::Emitter;let _=app.emit("menu-action",e.id().0.clone()); })
 .setup(|app|{
 let dir=app.path().app_data_dir()?;
 fs::create_dir_all(dir.join("media"))?;
 let listener=std::net::TcpListener::bind("127.0.0.1:0")?;
 listener.set_nonblocking(true)?;
 let origin=format!("http://{}",listener.local_addr()?);
 let token=id();
 app.manage(Studio{dir,resources:app.path().resource_dir()?.join("resources"),base:format!("{origin}/{token}/"),write:Mutex::new(())});
 if let Err(error)=agent::start(app.handle().clone()){eprintln!("Agent bridge unavailable: {error}")}
 let router=Router::new().route(&format!("/{token}/{{key}}"),get(stream)).route(&format!("/{token}/frame"),post(export::frame).layer(DefaultBodyLimit::max(34_000_000))).fallback(frontend).with_state(app.handle().clone());
 tauri::async_runtime::spawn(async move{let tcp=tokio::net::TcpListener::from_std(listener).unwrap();let _=axum::serve(tcp,router).await;});
 let mut config=app.config().app.windows[0].clone();
 let allowed=if cfg!(debug_assertions){"http://localhost:1420".to_string()}else{
 app.add_capability(json!({"identifier":"local-editor","windows":["main"],"remote":{"urls":[format!("{origin}/*")]},"permissions":["core:default","studio"]}).to_string().as_str())?;
 config.url=tauri::WebviewUrl::External(origin.parse()?);origin};
 WebviewWindowBuilder::from_config(app,&config)?.on_navigation(move|u|u.origin().ascii_serialization()==allowed&&u.path()=="/").build()?;
 Ok(())
 }).invoke_handler(tauri::generate_handler![agent::agent_reply,agent::agent_ready,agent::agent_frame,nano::engines,nano::install_cohere,bootstrap,save,catalog,media::pick,media::backup,media::restore,audio::record,audio::stop,audio::transcribe,audio::cancel_speech,export::begin,export::finish,export::cancel])
 .run(tauri::generate_context!()).expect("VityStudio failed to start")
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ignore_window_preferences() {
        use std::path::Path;
        assert!(!is_project(Path::new(".window-state.json")));
        assert!(is_project(Path::new(&format!("{}.json", id()))));
        assert!(!is_project(Path::new(&format!("{}.part", id()))));
    }
    #[test]
    fn fts() {
        let hits = search(std::path::Path::new("resources/catalog.db"), "rocke", 0).unwrap();
        assert!(hits.iter().any(|x| x.0 == "rocket"))
    }
    #[tokio::test]
    async fn ranges() {
        let req = Request::builder()
            .header(header::RANGE, "bytes=2-7")
            .body(Body::empty())
            .unwrap();
        let res = ServeFile::new("Cargo.toml").try_call(req).await.unwrap();
        assert_eq!(res.status(), 206);
        assert_eq!(
            axum::body::to_bytes(Body::new(res.into_body()), 100)
                .await
                .unwrap()
                .len(),
            6
        )
    }
}
