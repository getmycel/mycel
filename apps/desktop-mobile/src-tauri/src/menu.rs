//! The desktop app's menu bar. Every item of ours sends its id to the UI as
//! a [`MENU_EVENT`] event; the UI does what the same action does elsewhere.
//! The exceptions are the "Open Recent" entries, which [`crate::recent`] runs.
//! The ids are the web app's command ids (`apps/web/src/commands.ts`).
//!
//! Only app-level actions get accelerators. Keys the editor handles itself
//! (undo, formatting, Ctrl+\\ for the split view…) have none: a menu
//! accelerator takes the key before the webview sees it.

use tauri::menu::{Menu, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter as _, Runtime};

/// The event carrying a chosen menu item's id.
pub const MENU_EVENT: &str = "menu";

/// Build the menu bar.
///
/// # Errors
/// If the platform's menu can't be created.
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let item = |id: &str, text: &str, accelerator: Option<&str>| {
        let builder = MenuItemBuilder::with_id(id, text);
        match accelerator {
            Some(keys) => builder.accelerator(keys).build(app),
            None => builder.build(app),
        }
    };

    let open_recent = crate::recent::build_submenu(app)?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&item("new-page", "New Page", Some("CmdOrCtrl+N"))?)
        .item(&item("new-folder", "New Folder", None)?)
        .item(&item("new-from-template", "New from Template…", None)?)
        .separator()
        .item(&item("open", "Open…", Some("CmdOrCtrl+O"))?)
        .item(&open_recent)
        .item(&item("import", "Import Typst File…", None)?)
        .separator()
        // The workspace's templates, fonts and plugins (the web app's "Mycel ▾" menu).
        .item(&item("library", "Library…", None)?)
        .separator()
        .item(&item("save", "Save", Some("CmdOrCtrl+S"))?)
        .item(&item("save-as", "Save As…", Some("CmdOrCtrl+Shift+S"))?)
        .item(&item("export-mycel", "Export .mycel…", None)?)
        .item(&item("export-pdf", "Export PDF…", None)?)
        .item(&item("export-html", "Export HTML…", None)?)
        .item(&item("export-typst", "Export .typ…", None)?)
        .separator();
    // GTK has no native Quit or Close Window: muda leaves those predefined
    // items greyed out there. Linux and Windows get their own items instead,
    // which the UI runs through the unsaved-changes guard. macOS keeps the
    // standard ones (⌘Q and ⌘W are handled by the system).
    #[cfg(target_os = "macos")]
    let file = file.close_window().quit();
    #[cfg(not(target_os = "macos"))]
    let file = file
        .item(&item("close-window", "Close Window", Some("CmdOrCtrl+W"))?)
        .item(&item("quit", "Quit", Some("CmdOrCtrl+Q"))?);
    let file = file.build()?;

    let edit = SubmenuBuilder::new(app, "Edit")
        .item(&item("undo", "Undo", None)?)
        .item(&item("redo", "Redo", None)?);
    // macOS needs these for the clipboard keys to reach the webview; on
    // Linux and Windows the webview handles the keys itself.
    #[cfg(target_os = "macos")]
    let edit = edit.separator().cut().copy().paste().select_all();
    let edit = edit.build()?;

    let view = SubmenuBuilder::new(app, "View")
        .item(&item("view-edit", "Editor Only", None)?)
        .item(&item("view-split", "Editor and Preview", None)?)
        .item(&item("view-preview", "Preview Only", None)?)
        .separator()
        .item(&item("toggle-sidebar", "Toggle Sidebar", None)?)
        .item(&item("show-caret", "Show Caret in Preview", None)?)
        .separator()
        .item(&item("toggle-split", "Two Pages Side by Side", None)?)
        .build()?;

    let page = SubmenuBuilder::new(app, "Page")
        .item(&item("template-options", "Template Options…", None)?)
        .item(&item("files", "Files…", None)?)
        .item(&item("open-to-side", "Open to the Side", None)?)
        .item(&item("star", "Star or Unstar", None)?)
        .separator()
        .item(&item("delete", "Delete Page…", None)?)
        .build()?;

    let help = SubmenuBuilder::new(app, "Help")
        .item(&item("shortcuts", "Keyboard Shortcuts", None)?)
        .separator()
        .about(None)
        .build()?;

    Menu::with_items(app, &[&file, &edit, &view, &page, &help])
}

/// Run a chosen item: the "Open Recent" ones here, all others by the UI.
pub fn forward<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if crate::recent::handle_menu_item(app, id) {
        return;
    }
    if let Err(error) = app.emit(MENU_EVENT, id) {
        log::warn!("couldn't send menu item {id} to the UI: {error}");
    }
}
