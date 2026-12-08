//! The desktop app's menu bar. Every item of ours sends its id to the UI as
//! a [`MENU_EVENT`] event; the UI does what the same action does elsewhere.
//! The exceptions are the "Open Recent" entries, which [`crate::recent`] runs.
//! The ids are the web app's command ids (`apps/web/src/commands.ts`).
//!
//! Only app-level actions get accelerators. Keys the editor handles itself
//! (undo, formatting, Ctrl+\\ for the split view…) have none: a menu
//! accelerator takes the key before the webview sees it.

use tauri::menu::{Menu, MenuItemBuilder, SubmenuBuilder};
use tauri::Manager as _;
use tauri::{AppHandle, Emitter as _, Runtime};

/// The event carrying a chosen menu item's id.
pub const MENU_EVENT: &str = "menu";

/// The id of View › Hide Menu Bar.
const HIDE_MENU_BAR: &str = "hide-menu-bar";

/// Hiding the menu bar (Linux and Windows; macOS's bar is the system's). The web app
/// calls these only on Linux and Windows.
///
/// Hidden is remembered in the store's meta table and applied at start
/// ([`bar::restore`]). Alt alone shows it for one use ([`menu_bar_peek`]):
/// choosing an item, a click in the page or Alt again hides it.
///
/// GTK only fires a menu's accelerators while its bar is drawn, so while it is
/// hidden the web app handles Ctrl+N, O, S, Shift+S, W, Q and M itself.
pub mod bar {
    #![expect(
        clippy::needless_pass_by_value,
        reason = "Tauri passes the window and command state by value"
    )]

    use std::sync::atomic::{AtomicBool, Ordering};

    use tauri::{Runtime, State, WebviewWindow};

    use crate::store::StoreState;

    /// The store meta key; `"1"` when the bar is hidden.
    const HIDDEN_KEY: &str = "menu-bar-hidden";

    /// Whether the bar is shown only for now (by Alt).
    #[derive(Default)]
    pub struct MenuBarState {
        peeking: AtomicBool,
    }

    fn set_visible<R: Runtime>(window: &WebviewWindow<R>, visible: bool) {
        let result = if visible { window.show_menu() } else { window.hide_menu() };
        if let Err(error) = result {
            log::warn!("couldn't change the menu bar: {error}");
        }
    }

    fn remembered_hidden(store: &StoreState) -> bool {
        store.0.meta(HIDDEN_KEY).ok().flatten().as_deref() == Some("1")
    }

    /// Hide the bar at start when it was hidden last time.
    pub fn restore<R: Runtime>(window: &WebviewWindow<R>, store: &StoreState) {
        if remembered_hidden(store) {
            set_visible(window, false);
        }
    }

    /// Show or hide the bar for good and remember it. Ends a peek either way.
    pub fn set<R: Runtime>(window: &WebviewWindow<R>, state: &MenuBarState, store: &StoreState, visible: bool) {
        state.peeking.store(false, Ordering::SeqCst);
        set_visible(window, visible);
        if let Err(error) = store.0.set_meta(HIDDEN_KEY, if visible { "0" } else { "1" }) {
            log::warn!("couldn't remember the menu bar: {error}");
        }
    }

    /// Hide a bar shown by Alt; a bar shown for good stays.
    pub fn end_peek<R: Runtime>(window: &WebviewWindow<R>, state: &MenuBarState) {
        if state.peeking.swap(false, Ordering::SeqCst) {
            set_visible(window, false);
        }
    }

    /// Ctrl+M while the bar is hidden (its own accelerator, View › Hide Menu
    /// Bar, fires only while it shows), or the app menu's "Show menu bar":
    /// show it for good.
    #[tauri::command]
    pub fn menu_bar_show<R: Runtime>(
        window: WebviewWindow<R>,
        state: State<'_, MenuBarState>,
        store: State<'_, StoreState>,
    ) {
        set(&window, &state, &store, true);
    }

    /// Alt alone: show a hidden bar for one use, or hide one shown that way.
    /// Returns whether the bar is now shown for one use.
    #[tauri::command]
    pub fn menu_bar_peek<R: Runtime>(window: WebviewWindow<R>, state: State<'_, MenuBarState>) -> bool {
        if state.peeking.load(Ordering::SeqCst) {
            end_peek(&window, &state);
            return false;
        }
        if window.is_menu_visible().unwrap_or(true) {
            return false;
        }
        set_visible(&window, true);
        state.peeking.store(true, Ordering::SeqCst);
        true
    }

    /// A click in the page: hide a bar shown by Alt.
    #[tauri::command]
    pub fn menu_bar_end_peek<R: Runtime>(window: WebviewWindow<R>, state: State<'_, MenuBarState>) {
        end_peek(&window, &state);
    }
}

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
        .item(&item("import", "Import…", None)?)
        .separator()
        // The workspace's templates, fonts and plugins (the web app's "Mycel ▾" menu).
        .item(&item("library", "Library…", None)?)
        .separator()
        .item(&item("save", "Save", Some("CmdOrCtrl+S"))?)
        .item(&item("save-as", "Save As…", Some("CmdOrCtrl+Shift+S"))?)
        // One Export… like the page menu: the dialog picks the format (and remembers it).
        .item(&item("export", "Export…", None)?)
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
    // Linux and Windows apps keep Settings at the end of Edit; the app has no
    // macOS application menu of its own to put it in.
    let edit = edit
        .separator()
        .item(&item("settings", "Settings…", None)?)
        .build()?;

    let view = SubmenuBuilder::new(app, "View")
        .item(&item("view-edit", "Editor Only", None)?)
        .item(&item("view-split", "Editor and Preview", None)?)
        .item(&item("view-preview", "Preview Only", None)?)
        .separator()
        .item(&item("toggle-sidebar", "Toggle Sidebar", None)?)
        .item(&item("show-caret", "Show Caret in Preview", None)?)
        .separator()
        .item(&item("toggle-split", "Two Pages Side by Side", None)?);
    // Only reachable while the bar shows, so it can always say "Hide". macOS
    // has the system's menu bar, which the app can't hide.
    #[cfg(not(target_os = "macos"))]
    let view = view
        .separator()
        .item(&item(HIDE_MENU_BAR, "Hide Menu Bar", Some("CmdOrCtrl+M"))?);
    let view = view.build()?;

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
        .item(&item("check-updates", "Check for Updates…", None)?)
        .about(None)
        .build()?;

    Menu::with_items(app, &[&file, &edit, &view, &page, &help])
}

/// Run a chosen item: the "Open Recent" ones here, all others by the UI.
pub fn forward<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let state = app.state::<bar::MenuBarState>();
        if id == HIDE_MENU_BAR {
            bar::set(&window, &state, &app.state::<crate::store::StoreState>(), false);
            let text = "Menu bar hidden. Alt shows it once, Ctrl+M brings it back.";
            if let Err(error) = app.emit("notify", text) {
                log::warn!("couldn't tell the UI the menu bar is hidden: {error}");
            }
            return;
        }
        // A bar shown by Alt goes away once it has been used.
        bar::end_peek(&window, &state);
    }
    if crate::recent::handle_menu_item(app, id) {
        return;
    }
    if let Err(error) = app.emit(MENU_EVENT, id) {
        log::warn!("couldn't send menu item {id} to the UI: {error}");
    }
}
