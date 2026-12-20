use super::*;
use std::{
    fs::File,
    io::{Read, Write},
    process::Command,
};
use tauri_plugin_dialog::DialogExt;
pub const TYPES: &[&str] = &[
    "png", "jpg", "jpeg", "webp", "gif", "mp4", "mov", "m4v", "mp3", "m4a", "aac", "wav", "aiff",
    "flac", "ttf", "otf",
];
pub fn tool(name: &str) -> Result<Command> {
    let exe = std::env::current_exe().map_err(err)?;
    let mut cmd = Command::new(exe.with_file_name(name));
    cmd.args(["-v", "error"]);
    Ok(cmd)
}
pub fn probe(path: &std::path::Path) -> Result<Value> {
    let out = tool("ffprobe")?
        .args([
            "-protocol_whitelist",
            "file",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
        ])
        .arg(path)
        .output()
        .map_err(err)?;
    if !out.status.success() {
        return Err("This file could not be read. Try H.264 MP4 or WAV.".into());
    }
    serde_json::from_slice(&out.stdout).map_err(err)
}
#[tauri::command]
pub async fn pick(
    ticket: Option<String>,
    app: AppHandle,
    s: State<'_, Studio>,
) -> Result<Option<Value>> {
    let path = if let Some(ticket) = ticket {
        agent::authorized(&app, &ticket, "import_media")?
    } else {
        let Some(f) = app
            .dialog()
            .file()
            .add_filter("Media and fonts", TYPES)
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        f.into_path().map_err(err)?
    };
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    let key = format!("{}.{}", id(), ext);
    let dest = s.asset(&key)?;
    let name = path.file_stem().unwrap_or_default().to_string_lossy();
    let mut length = 0.;
    let mut sound = false;
    let kind = match ext.as_str() {
        "png" | "jpg" | "jpeg" | "webp" | "gif" => "image",
        "ttf" | "otf" => "font",
        _ => {
            let info = probe(&path)?;
            length = info["format"]["duration"]
                .as_str()
                .and_then(|s| s.parse::<f64>().ok())
                .unwrap_or(0.);
            let streams = info["streams"].as_array().ok_or("No media streams")?;
            sound = streams.iter().any(|v| v["codec_type"] == "audio");
            if streams
                .iter()
                .any(|v| v["codec_type"] == "video" && v["disposition"]["attached_pic"] != 1)
            {
                "video"
            } else {
                "audio"
            }
        }
    };
    fs::copy(path.as_path(), dest).map_err(err)?;
    Ok(Some(
        json!({"key":key,"name":name,"kind":kind,"length":length,"sound":sound}),
    ))
}
pub fn output(app: &AppHandle, ext: &str, name: &str) -> Result<Option<PathBuf>> {
    let file = name
        .chars()
        .filter(|c| c.is_alphanumeric() || " -_".contains(*c))
        .take(90)
        .collect::<String>();
    let Some(p) = app
        .dialog()
        .file()
        .add_filter(ext, &[ext])
        .set_file_name(format!("{file}.{ext}"))
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = p.into_path().map_err(err)?;
    if !path.extension().is_some_and(|e| e == ext) {
        return Err(format!("Choose a .{ext} destination"));
    }
    Ok(Some(path))
}
fn pack(s: &Studio, p: &Value, dest: &std::path::Path) -> Result<()> {
    let mut zip = zip::ZipWriter::new(File::create(dest).map_err(err)?);
    let opts =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    zip.start_file("project.json", opts).map_err(err)?;
    zip.write_all(&serde_json::to_vec(p).map_err(err)?)
        .map_err(err)?;
    for a in p["assets"].as_array().ok_or("Missing assets")? {
        let key = a["key"].as_str().ok_or("Missing media id")?;
        let mut src = File::open(s.asset(key)?).map_err(err)?;
        zip.start_file(key, opts).map_err(err)?;
        std::io::copy(&mut src, &mut zip).map_err(err)?;
    }
    zip.finish().map_err(err)?;
    Ok(())
}
fn unpack(s: &Studio, file: File) -> Result<Value> {
    let mut zip = zip::ZipArchive::new(file).map_err(err)?;
    let mut raw = String::new();
    zip.by_name("project.json")
        .map_err(err)?
        .take(32_000_001)
        .read_to_string(&mut raw)
        .map_err(err)?;
    let p: Value = serde_json::from_str(&raw).map_err(err)?;
    let mut total = 0u64;
    for asset in p["assets"].as_array().ok_or("Missing assets")? {
        let old = asset["key"].as_str().ok_or("Missing key")?;
        s.asset(old)?;
        let new = format!("{}.{}", id(), old.split_once('.').unwrap().1);
        let mut entry = zip.by_name(old).map_err(err)?;
        total = total.saturating_add(entry.size());
        if total > 32_000_000_000 {
            return Err("Archive too large".into());
        }
        let size = entry.size();
        let mut dest = File::create_new(s.asset(&new)?).map_err(err)?;
        if std::io::copy(&mut entry.by_ref().take(size + 1), &mut dest).map_err(err)? != size {
            return Err("Corrupt backup".into());
        }
        raw = raw.replace(old, &new);
    }
    let mut result: Value = serde_json::from_str(&raw).map_err(err)?;
    result["id"] = json!(id());
    Ok(result)
}
#[tauri::command]
pub async fn backup(
    ticket: Option<String>,
    app: AppHandle,
    s: State<'_, Studio>,
    project: Value,
) -> Result<bool> {
    let agent = ticket.is_some();
    let path = if let Some(ticket) = ticket {
        agent::authorized(&app, &ticket, "backup")?
    } else {
        let Some(path) = output(
            &app,
            "vboard",
            project["name"].as_str().unwrap_or("Project"),
        )?
        else {
            return Ok(false);
        };
        path
    };
    let temp = path.with_extension(format!("{}.part", id()));
    pack(&s, &project, &temp).inspect_err(|_| {
        let _ = fs::remove_file(&temp);
    })?;
    publish(&temp, &path, agent)?;
    Ok(true)
}
#[tauri::command]
pub async fn restore(
    ticket: Option<String>,
    app: AppHandle,
    s: State<'_, Studio>,
) -> Result<Option<Value>> {
    if let Some(ticket) = ticket {
        let path = agent::authorized(&app, &ticket, "restore")?;
        return Ok(Some(unpack(&s, File::open(path).map_err(err)?)?));
    }
    let Some(f) = app
        .dialog()
        .file()
        .add_filter("VityStudio backup", &["vboard"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    Ok(Some(unpack(
        &s,
        File::open(f.into_path().map_err(err)?).map_err(err)?,
    )?))
}
#[test]
fn roundtrip() {
    let dir = std::env::temp_dir().join(id());
    fs::create_dir_all(dir.join("media")).unwrap();
    let s = Studio {
        dir: dir.clone(),
        resources: dir.clone(),
        base: String::new(),
        write: Mutex::new(()),
    };
    let key = format!("{}.wav", id());
    fs::write(s.asset(&key).unwrap(), b"sample").unwrap();
    let p = json!({"id":id(),"assets":[{"key":key}],"clips":[{"file":key}]});
    let path = dir.join("test.vboard");
    pack(&s, &p, &path).unwrap();
    let back = unpack(&s, File::open(path).unwrap()).unwrap();
    let new = back["clips"][0]["file"].as_str().unwrap();
    assert_ne!(new, key);
    assert_eq!(fs::read(s.asset(new).unwrap()).unwrap(), b"sample");
    assert!(s.asset("../foo.wav").is_err());
    fs::remove_dir_all(dir).unwrap()
}

pub fn publish(temp: &std::path::Path, path: &std::path::Path, new_only: bool) -> Result<()> {
    if new_only {
        // Both paths are siblings. The hard link atomically rejects an existing destination.
        let result = fs::hard_link(temp, path).map_err(err);
        let _ = fs::remove_file(temp);
        result
    } else {
        fs::rename(temp, path).map_err(err)
    }
}
