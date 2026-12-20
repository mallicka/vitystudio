use tauri::{
    AppHandle, Wry,
    menu::{Menu, MenuBuilder, MenuItem, SubmenuBuilder},
};
pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let key = |id: &str, name: &str, k: &str| MenuItem::with_id(app, id, name, true, Some(k));
    let main = SubmenuBuilder::new(app, "VityStudio")
        .about(None)
        .item(&key("settings", "Project Settings…", "Cmd+,")?)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&key("new", "New Project…", "Cmd+N")?)
        .item(&key("home", "Projects", "Cmd+O")?)
        .item(&key("save", "Save", "Cmd+S")?)
        .separator()
        .item(&key("import", "Import Media…", "Cmd+I")?)
        .text("backup", "Save Backup…")
        .text("restore", "Restore Backup…")
        .item(&key("export", "Export Movie…", "Cmd+E")?)
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .item(&key("undo", "Undo", "Cmd+Z")?)
        .item(&key("redo", "Redo", "Cmd+Shift+Z")?)
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let timeline = SubmenuBuilder::new(app, "Timeline")
        .item(&key("split", "Split Clip", "Cmd+B")?)
        .item(&key("duplicate", "Duplicate Clip", "Cmd+D")?)
        .text("play", "Play / Pause")
        .build()?;
    let mut studio = SubmenuBuilder::new(app, "Studio");
    for (i, name) in ["Board", "Graphics", "Media", "Camera", "Captions", "Audio"]
        .iter()
        .enumerate()
    {
        studio = studio.item(&key(name, name, &format!("Cmd+{}", i + 1))?)
    }
    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .fullscreen()
        .close_window()
        .build()?;
    MenuBuilder::new(app)
        .items(&[&main, &file, &edit, &timeline, &studio.build()?, &window])
        .build()
}
