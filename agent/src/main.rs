use serde_json::{Value, json};
use std::{
    env,
    io::{self, BufRead, Read, Write},
    os::unix::net::UnixStream,
    process::Command,
    time::Duration,
};
type Result<T> = std::result::Result<T, String>;
const VERSION: &str = env!("CARGO_PKG_VERSION");
const TOOLS: &str = include_str!("../tools.json");
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn tools() -> Vec<Value> {
    serde_json::from_str(TOOLS).unwrap()
}
fn connect() -> Result<UnixStream> {
    let path = env::home_dir()
        .ok_or("Missing home")?
        .join("Library/Application Support/studio.vity.mac/agent/v2.sock");
    if let Ok(s) = UnixStream::connect(&path) {
        return Ok(s);
    }
    let bin = env::current_exe().map_err(err)?;
    let app = bin.ancestors().nth(3).ok_or("Cannot locate app")?;
    if !app.extension().is_some_and(|v| v == "app") {
        return Err("Open VityStudio 0.2 or newer, then retry".into());
    }
    if !Command::new("/usr/bin/open")
        .arg("-g")
        .arg(app)
        .status()
        .map_err(err)?
        .success()
    {
        return Err("Failed to launch VityStudio".into());
    }
    for _ in 0..150 {
        std::thread::sleep(Duration::from_millis(100));
        if let Ok(s) = UnixStream::connect(&path) {
            return Ok(s);
        }
    }
    Err("VityStudio did not become ready. Check the app window.".into())
}
fn call(name: &str, args: Value) -> Result<Value> {
    if !tools().iter().any(|t| t["name"] == name) {
        return Err("Unknown command. Run vity help".into());
    }
    if !args.is_object() {
        return Err("Expected a JSON object".into());
    }
    let mut stream = connect()?;
    stream
        .set_read_timeout(Some(Duration::from_secs(21600)))
        .map_err(err)?;
    let data = json!({"name":name,"args":args}).to_string();
    if data.len() > 32_000_000 {
        return Err("Request exceeds 32 MB".into());
    }
    stream.write_all(data.as_bytes()).map_err(err)?;
    stream.shutdown(std::net::Shutdown::Write).map_err(err)?;
    let response: Value = serde_json::from_reader(stream.take(64_000_000)).map_err(err)?;
    if let Some(e) = response["error"].as_str() {
        Err(e.into())
    } else {
        Ok(response["result"].clone())
    }
}
fn rpc(v: &Value) -> Option<Value> {
    let id = v.get("id")?;
    let p = &v["params"];
    let mut response = json!({"jsonrpc":"2.0","id":id});
    let result = match v["method"].as_str().unwrap_or("") {
        "initialize" => {
            let version = match p["protocolVersion"].as_str() {
                Some(v @ ("2024-11-05" | "2025-03-26" | "2025-06-18" | "2025-11-25")) => v,
                _ => "2025-11-25",
            };
            json!({"protocolVersion":version,"capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"vitystudio","version":VERSION},"instructions":"Use state first. All tools operate on the live local editor. Times are seconds. Pass an absolute, unused output path. Wait for long operations."})
        }
        "ping" => json!({}),
        "tools/list" => json!({"tools":tools()}),
        "tools/call" => {
            let name = p["name"].as_str().unwrap_or("");
            let args = p.get("arguments").cloned().unwrap_or(json!({}));
            match call(name, args) {
                Ok(result) => {
                    json!({"content":[{"type":"text","text":result.to_string()}],"isError":false})
                }
                Err(e) => json!({"content":[{"type":"text","text":e}],"isError":true}),
            }
        }
        _ => {
            response["error"] = json!({"code":-32601,"message":"Method not found"});
            return Some(response);
        }
    };
    response["result"] = result;
    Some(response)
}
fn serve() {
    let output = std::sync::Arc::new(std::sync::Mutex::new(io::stdout()));
    let mut workers = vec![];
    for line in io::stdin().lock().lines().map_while(|s| s.ok()) {
        if line.trim().is_empty() {
            continue;
        }
        let v: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(_) => {
                println!(
                    "{}",
                    json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Invalid JSON"}})
                );
                continue;
            }
        };
        let out = output.clone();
        let run = move || {
            if let Some(reply) = rpc(&v) {
                if let Ok(mut stream) = out.lock() {
                    let _ = writeln!(stream, "{reply}");
                    let _ = stream.flush();
                }
            }
        };
        workers.retain(|t: &std::thread::JoinHandle<()>| !t.is_finished());
        if workers.len() < 8 {
            workers.push(std::thread::spawn(run))
        } else {
            run()
        }
    }
    for t in workers {
        let _ = t.join();
    }
}
fn install_skill(root: Option<String>) -> Result<()> {
    let exe = env::current_exe().map_err(err)?;
    let source = exe
        .parent()
        .ok_or("App not found")?
        .join("../Resources/resources/vitystudio");
    if !source.join("SKILL.md").is_file() {
        return Err("Bundled skill not found. Run the CLI inside VityStudio.app".into());
    }
    let dest = match root {
        Some(path) => std::path::PathBuf::from(path),
        None => env::var_os("CODEX_HOME")
            .map(std::path::PathBuf::from)
            .unwrap_or(env::home_dir().ok_or("Missing home")?.join(".codex"))
            .join("skills"),
    }
    .join("vitystudio");
    std::fs::create_dir_all(dest.parent().unwrap()).map_err(err)?;
    std::fs::create_dir(&dest).map_err(|e| {
        format!(
            "Cannot create {}. Existing skills are preserved. {e}",
            dest.display()
        )
    })?;
    std::fs::create_dir(dest.join("agents")).map_err(err)?;
    for file in ["SKILL.md", "agents/openai.yaml"] {
        std::fs::copy(source.join(file), dest.join(file)).map_err(err)?;
    }
    println!("{}", json!({"installed":dest}));
    Ok(())
}
fn main() {
    let mut args = env::args().skip(1);
    let command = args.next().unwrap_or_else(|| "help".into());
    match command.as_str() {
        "mcp" => serve(),
        "mcp-config" => println!(
            "{}",
            json!({"mcpServers":{"vitystudio":{"command":env::current_exe().unwrap(),"args":["mcp"]}}})
        ),
        "install-skill" => {
            if let Err(e) = install_skill(args.next()) {
                eprintln!("{e}");
                std::process::exit(1)
            }
        }
        "--version" | "version" => println!("{VERSION}"),
        "tools" => println!("{TOOLS}"),
        "--help" | "-h" | "help" => {
            if let Some(name) = args.next() {
                if let Some(t) = tools().iter().find(|t| t["name"] == name) {
                    println!("{}", serde_json::to_string_pretty(t).unwrap())
                } else {
                    eprintln!("Unknown command");
                    std::process::exit(2)
                }
            } else {
                println!(
                    "VityStudio {VERSION}\nUsage: vity COMMAND '[JSON object]'   (use - for stdin or @file.json)\n       vity help COMMAND | tools | mcp | mcp-config | install-skill [skills-directory]\n"
                );
                for t in tools() {
                    println!(
                        "{:18} {}",
                        t["name"].as_str().unwrap(),
                        t["description"].as_str().unwrap()
                    )
                }
            }
        }
        cmd => {
            let mut data = args.next().unwrap_or_else(|| "{}".into());
            let input = if data == "-" {
                data.clear();
                io::stdin().read_to_string(&mut data).map(|_| data)
            } else if let Some(f) = data.strip_prefix('@') {
                std::fs::read_to_string(f)
            } else {
                Ok(data)
            };
            let res = input
                .map_err(err)
                .and_then(|s| serde_json::from_str(&s).map_err(err))
                .and_then(|v| call(cmd, v));
            match res {
                Ok(v) => println!("{v}"),
                Err(e) => {
                    eprintln!("{}", json!({"error":e}));
                    std::process::exit(1)
                }
            }
        }
    }
}
#[test]
fn handshake() {
    assert!(rpc(&json!({"method":"notifications/initialized"})).is_none());
    assert_eq!(
        rpc(&json!({"id":2,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}))
            .unwrap()["result"]["protocolVersion"],
        "2025-06-18"
    );
    assert!(tools().len() > 20);
}
