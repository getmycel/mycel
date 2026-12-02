//! The "Open Recent" list (desktop only): the last [`MAX_RECENT`] `.typ` files
//! that were opened or that a page was saved to, most recent first.
//!
//! Rust owns the list. It lives in the store's `meta` table (as a JSON array of
//! absolute paths) so it survives restarts, and in the File menu's "Open
//! Recent" submenu, which is rebuilt whenever the list changes. Choosing an
//! entry opens the file as if it had been handed over by the file manager (the
//! UI's `files-opened` flow), so the UI needs no code of its own for it.
//!
//! A file that no longer exists is dropped from the list and the UI is told
//! through a [`NOTIFY_EVENT`] event, which it shows as a message.

use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

use tauri::menu::{MenuItemBuilder, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter as _, Manager as _, Runtime};

use crate::files::FilesState;
use crate::store::{Store, StoreError, StoreState};

/// The most files the list keeps.
pub const MAX_RECENT: usize = 10;

/// The event carrying a message for the UI to show (a plain string).
pub const NOTIFY_EVENT: &str = "notify";

/// Id of the "Open Recent" submenu.
pub const SUBMENU_ID: &str = "open-recent";

/// Id of the "Clear Recent" item.
pub const CLEAR_ID: &str = "clear-recent";

/// Ids of the file items are this followed by the item's index in the list.
const ITEM_PREFIX: &str = "open-recent:";

/// The `meta` key the list is stored under.
const META_KEY: &str = "recentFiles";

/// Parent folders longer than this many characters are shortened in labels.
const MAX_DIR_CHARS: usize = 36;

/// The list itself: absolute paths, most recent first, without duplicates.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct RecentList {
    paths: Vec<String>,
}

impl RecentList {
    /// A list from stored `paths` (most recent first), deduplicated and capped.
    pub fn from_paths(paths: impl IntoIterator<Item = String>) -> Self {
        let mut list = Self::default();
        for path in paths {
            if !list.paths.contains(&path) && list.paths.len() < MAX_RECENT {
                list.paths.push(path);
            }
        }
        list
    }

    /// Put `path` first, dropping an earlier entry for it and the oldest
    /// entries beyond [`MAX_RECENT`].
    pub fn push(&mut self, path: &str) {
        self.paths.retain(|known| known != path);
        self.paths.insert(0, path.to_owned());
        self.paths.truncate(MAX_RECENT);
    }

    /// Drop `path`; whether it was in the list.
    pub fn remove(&mut self, path: &str) -> bool {
        let before = self.paths.len();
        self.paths.retain(|known| known != path);
        self.paths.len() != before
    }

    /// Drop everything; whether there was anything.
    pub fn clear(&mut self) -> bool {
        let had = !self.paths.is_empty();
        self.paths.clear();
        had
    }

    /// The paths, most recent first.
    pub fn paths(&self) -> &[String] {
        &self.paths
    }
}

/// Read the stored list. An unreadable value counts as an empty list: losing
/// a convenience list is better than failing to start.
///
/// # Errors
/// If the database can't be read.
pub fn load_list(store: &Store) -> Result<RecentList, StoreError> {
    let Some(json) = store.meta(META_KEY)? else {
        return Ok(RecentList::default());
    };
    match serde_json::from_str::<Vec<String>>(&json) {
        Ok(paths) => Ok(RecentList::from_paths(paths)),
        Err(error) => {
            log::warn!("ignoring the stored recent files: {error}");
            Ok(RecentList::default())
        }
    }
}

/// Store `list`.
///
/// # Errors
/// If the database can't be written.
pub fn save_list(store: &Store, list: &RecentList) -> Result<(), StoreError> {
    let json = serde_json::to_string(list.paths()).unwrap_or_else(|_| "[]".to_owned());
    store.set_meta(META_KEY, &json)
}

// ---- Labels -----------------------------------------------------------------

/// `dir` with the home folder as `~`, and a long path cut to its last two
/// folders (`…/work/reports`).
fn short_dir(dir: &Path, home: Option<&Path>) -> String {
    let full = match home.and_then(|home| dir.strip_prefix(home).ok()) {
        Some(rest) if rest.as_os_str().is_empty() => "~".to_owned(),
        Some(rest) => format!("~/{}", rest.display()),
        None => dir.display().to_string(),
    };
    if full.chars().count() <= MAX_DIR_CHARS {
        return full;
    }
    let parts: Vec<&str> = full
        .split(['/', '\\'])
        .filter(|part| !part.is_empty())
        .collect();
    let tail = &parts[parts.len().saturating_sub(2)..];
    format!("…/{}", tail.join("/"))
}

/// The menu text for `path`: the file name, then its folder in short form so
/// files with the same name can be told apart (`notes.typ — ~/work/a`).
/// `&` is doubled because menus read a single one as a mnemonic marker.
#[must_use]
pub fn label(path: &str, home: Option<&Path>) -> String {
    let path = Path::new(path);
    let name = path
        .file_name()
        .map_or_else(|| path.display().to_string(), |n| n.to_string_lossy().into_owned());
    let text = match path.parent() {
        Some(dir) if !dir.as_os_str().is_empty() => {
            format!("{name} — {}", short_dir(dir, home))
        }
        _ => name,
    };
    text.replace('&', "&&")
}

// ---- State ------------------------------------------------------------------

/// The list in memory, managed by Tauri (see [`load`]).
#[derive(Default)]
pub struct RecentState(Mutex<RecentList>);

impl RecentState {
    fn list(&self) -> MutexGuard<'_, RecentList> {
        // A plain list: a panic elsewhere can't leave it half-updated.
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// The "Open Recent" submenu, managed by Tauri once the menu is built.
struct RecentMenu<R: Runtime>(Submenu<R>);

/// Create the "Open Recent" submenu (empty until [`load`] fills it) and keep a
/// handle to it for rebuilding.
///
/// # Errors
/// If the platform's menu items can't be created.
pub fn build_submenu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Submenu<R>> {
    let submenu = Submenu::with_id(app, SUBMENU_ID, "Open Recent", true)?;
    let list = app
        .try_state::<RecentState>()
        .map(|state| state.list().clone())
        .unwrap_or_default();
    fill(app, &submenu, &list)?;
    app.manage(RecentMenu(submenu.clone()));
    Ok(submenu)
}

/// Replace the submenu's items with one per path in `list`, a separator and
/// "Clear Recent"; a disabled "No Recent Files" when `list` is empty.
fn fill<R: Runtime>(
    app: &AppHandle<R>,
    submenu: &Submenu<R>,
    list: &RecentList,
) -> tauri::Result<()> {
    for item in submenu.items()? {
        submenu.remove(&item)?;
    }
    if list.paths().is_empty() {
        let none = MenuItemBuilder::with_id("no-recent", "No Recent Files")
            .enabled(false)
            .build(app)?;
        return submenu.append(&none);
    }
    let home = app.path().home_dir().ok();
    for (index, path) in list.paths().iter().enumerate() {
        let item = MenuItemBuilder::with_id(
            format!("{ITEM_PREFIX}{index}"),
            label(path, home.as_deref()),
        )
        .build(app)?;
        submenu.append(&item)?;
    }
    submenu.append(&PredefinedMenuItem::separator(app)?)?;
    submenu.append(&MenuItemBuilder::with_id(CLEAR_ID, "Clear Recent").build(app)?)
}

/// Rebuild the submenu from the current list. It runs on the main thread, one
/// rebuild after the other, so concurrent changes can't interleave their
/// edits, and it never waits on a lock another thread holds while waiting for
/// the main thread.
fn refresh<R: Runtime>(app: &AppHandle<R>) {
    let handle = app.clone();
    let result = app.run_on_main_thread(move || {
        let (Some(menu), Some(state)) = (
            handle.try_state::<RecentMenu<R>>(),
            handle.try_state::<RecentState>(),
        ) else {
            return;
        };
        let list = state.list().clone();
        if let Err(error) = fill(&handle, &menu.0, &list) {
            log::warn!("couldn't rebuild the Open Recent menu: {error}");
        }
    });
    if let Err(error) = result {
        log::warn!("couldn't schedule the Open Recent menu update: {error}");
    }
}

/// Change the list with `change` (which says whether it did change), store
/// it and rebuild the menu.
fn update<R: Runtime>(app: &AppHandle<R>, change: impl FnOnce(&mut RecentList) -> bool) {
    let (Some(state), Some(store)) = (
        app.try_state::<RecentState>(),
        app.try_state::<StoreState>(),
    ) else {
        return;
    };
    {
        let mut list = state.list();
        if !change(&mut list) {
            return;
        }
        if let Err(error) = save_list(&store.0, &list) {
            log::warn!("couldn't store the recent files: {error}");
        }
    }
    refresh(app);
}

/// Read the stored list and show it in the menu. Call once the store is open.
pub fn load<R: Runtime>(app: &AppHandle<R>) {
    let (Some(state), Some(store)) = (
        app.try_state::<RecentState>(),
        app.try_state::<StoreState>(),
    ) else {
        return;
    };
    match load_list(&store.0) {
        Ok(list) => *state.list() = list,
        Err(error) => log::warn!("couldn't read the recent files: {error}"),
    }
    refresh(app);
}

/// Put `path` at the top of the list (a file was opened or saved to).
pub fn record<R: Runtime>(app: &AppHandle<R>, path: &Path) {
    // The same file reached through a link or a relative path is one entry.
    let path = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let path = path.display().to_string();
    update(app, |list| {
        list.push(&path);
        true
    });
}

/// Show `message` in the UI.
pub fn notify<R: Runtime>(app: &AppHandle<R>, message: &str) {
    if let Err(error) = app.emit(NOTIFY_EVENT, message) {
        log::warn!("couldn't tell the UI: {error} ({message})");
    }
}

/// Opening `path` from outside failed. If the file is gone it leaves the list;
/// either way the UI says what happened.
pub fn open_failed<R: Runtime>(app: &AppHandle<R>, path: &Path, error: &dyn std::fmt::Display) {
    let name = path
        .file_name()
        .map_or_else(|| path.display().to_string(), |n| n.to_string_lossy().into_owned());
    if path.exists() {
        notify(app, &format!("Couldn't open {name}: {error}"));
        return;
    }
    let key = path.display().to_string();
    let mut removed = false;
    update(app, |list| {
        removed = list.remove(&key);
        removed
    });
    let tail = if removed {
        " It was removed from Open Recent."
    } else {
        ""
    };
    notify(app, &format!("{name} doesn't exist any more.{tail}"));
}

/// Run a chosen "Open Recent" or "Clear Recent" item. Returns whether `id`
/// was one of those, i.e. whether it is dealt with.
pub fn handle_menu_item<R: Runtime>(app: &AppHandle<R>, id: &str) -> bool {
    if id == CLEAR_ID {
        update(app, RecentList::clear);
        return true;
    }
    let Some(index) = id
        .strip_prefix(ITEM_PREFIX)
        .and_then(|n| n.parse::<usize>().ok())
    else {
        return false;
    };
    let path = app
        .try_state::<RecentState>()
        .and_then(|state| state.list().paths().get(index).cloned());
    if let Some(path) = path {
        // A missing file ends up in `open_failed`.
        app.state::<FilesState>()
            .open_from_outside(app, [std::path::PathBuf::from(path)]);
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn list(paths: &[&str]) -> RecentList {
        RecentList::from_paths(paths.iter().map(|p| (*p).to_owned()))
    }

    #[test]
    fn push_should_put_the_newest_path_first() {
        let mut recent = list(&["/a.typ"]);
        recent.push("/b.typ");
        assert_eq!(recent.paths(), ["/b.typ", "/a.typ"]);
    }

    #[test]
    fn push_should_move_a_known_path_to_the_top_without_duplicating_it() {
        let mut recent = list(&["/a.typ", "/b.typ", "/c.typ"]);
        recent.push("/c.typ");
        assert_eq!(recent.paths(), ["/c.typ", "/a.typ", "/b.typ"]);
    }

    #[test]
    fn push_should_forget_the_oldest_path_beyond_the_cap() {
        let mut recent = RecentList::default();
        for n in 0..=MAX_RECENT {
            recent.push(&format!("/{n}.typ"));
        }
        assert_eq!(
            (recent.paths().len(), recent.paths().last().map(String::as_str)),
            (MAX_RECENT, Some("/1.typ"))
        );
    }

    #[test]
    fn from_paths_should_drop_duplicates_and_paths_beyond_the_cap() {
        let stored = (0..20).map(|n| format!("/{}.typ", n % 12));
        let recent = RecentList::from_paths(stored);
        assert_eq!(recent.paths().len(), MAX_RECENT);
    }

    #[test]
    fn remove_should_drop_only_that_path_and_say_so() {
        let mut recent = list(&["/a.typ", "/b.typ"]);
        let removed = (recent.remove("/a.typ"), recent.remove("/zzz.typ"));
        assert_eq!((removed, recent.paths()), ((true, false), ["/b.typ".to_owned()].as_slice()));
    }

    #[test]
    fn clear_should_empty_the_list_and_report_whether_it_had_entries() {
        let mut recent = list(&["/a.typ"]);
        let cleared = (recent.clear(), recent.clear());
        assert_eq!((cleared, recent.paths().len()), ((true, false), 0));
    }

    #[test]
    fn save_list_should_round_trip_through_the_store() {
        let store = Store::in_memory().unwrap();
        let recent = list(&["/b.typ", "/a.typ"]);
        save_list(&store, &recent).unwrap();
        assert_eq!(load_list(&store).unwrap(), recent);
    }

    #[test]
    fn load_list_should_be_empty_when_nothing_was_stored() {
        let store = Store::in_memory().unwrap();
        assert_eq!(load_list(&store).unwrap(), RecentList::default());
    }

    #[test]
    fn load_list_should_be_empty_when_the_stored_value_is_garbage() {
        let store = Store::in_memory().unwrap();
        store.set_meta(META_KEY, "{not json").unwrap();
        assert_eq!(load_list(&store).unwrap(), RecentList::default());
    }

    #[test]
    fn label_should_show_the_file_name_and_its_folder() {
        assert_eq!(label("/srv/docs/a.typ", None), "a.typ — /srv/docs");
    }

    #[test]
    fn label_should_abbreviate_the_home_folder() {
        let home = Path::new("/home/me");
        assert_eq!(
            label("/home/me/work/a.typ", Some(home)),
            "a.typ — ~/work"
        );
    }

    #[test]
    fn label_should_show_a_tilde_for_a_file_directly_in_the_home_folder() {
        let home = Path::new("/home/me");
        assert_eq!(label("/home/me/a.typ", Some(home)), "a.typ — ~");
    }

    #[test]
    fn label_should_keep_the_last_two_folders_of_a_long_path() {
        let label = label("/very/long/path/to/some/deeply/nested/projects/reports/a.typ", None);
        assert_eq!(label, "a.typ — …/projects/reports");
    }

    #[test]
    fn label_should_tell_same_named_files_apart() {
        let a = label("/x/one/notes.typ", None);
        let b = label("/x/two/notes.typ", None);
        assert_ne!(a, b);
    }

    #[test]
    fn label_should_double_ampersands_so_menus_dont_read_a_mnemonic() {
        assert_eq!(label("/a/R&D.typ", None), "R&&D.typ — /a");
    }
}
