//! `.typ` files on disk: opening one, the files it refers to, saving it back,
//! the recent list and watching for changes from other programs. The Tauri
//! app's `files.rs`, `recent.rs` and `watch.rs`, without its page store: here
//! a document is the file it was opened from.
//!
//! The UI never names a path of its own. Paths come from a native dialog or
//! the recent list, and Rust remembers them: an opened file may be saved and
//! have the files it refers to read, nothing else.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet, VecDeque};
use std::io::Write as _;
use std::path::{Component, Path, PathBuf};
use std::rc::Rc;
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::Duration;

use nsh_core::file_dialog::{FileFilter, OpenDialog, SaveDialog};
use nsh_core::prelude::*;
use typst_syntax::{SyntaxKind, SyntaxNode, ast};

/// Files bigger than this aren't taken along with a document.
const MAX_FILE_BYTES: u64 = 25 * 1024 * 1024;
/// At most this many files are taken along with a document.
const MAX_FILES: usize = 500;
/// The most files the recent list keeps.
const MAX_RECENT: usize = 10;
/// How long file events are held back, so one save is one event.
const DEBOUNCE: Duration = Duration::from_millis(400);

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // Plain maps: a panic elsewhere can't leave them half-updated.
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The opened files: absolute path → the bytes Mycel last read or wrote
/// there (`None` before a "Save as" writes it).
fn opened() -> &'static Mutex<HashMap<String, Option<Vec<u8>>>> {
    static OPENED: OnceLock<Mutex<HashMap<String, Option<Vec<u8>>>>> = OnceLock::new();
    OPENED.get_or_init(Default::default)
}

/// The files [`Files::load`] gave each engine, by engine.
fn loaded() -> &'static Mutex<HashMap<u32, HashSet<String>>> {
    static LOADED: OnceLock<Mutex<HashMap<u32, HashSet<String>>>> = OnceLock::new();
    LOADED.get_or_init(Default::default)
}

/// Held while an opened file is written and its known bytes updated (and
/// while it is compared), so Mycel's own saves never look like outside
/// changes.
static WRITES: Mutex<()> = Mutex::new(());

/// An opened `.typ` file.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Opened {
    /// Its absolute path: what the other calls take.
    pub path: String,
    /// The file name without `.typ`, for the title.
    pub title: String,
    /// Its text.
    pub source: String,
    /// The files in its folder it refers to (`image("photo.png")`,
    /// `#include "ch1.typ"`), relative to the folder.
    pub files: Vec<String>,
}

/// A file of the recent list.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Recent {
    /// Its absolute path.
    pub path: String,
    /// Its name, then its folder in short form (`notes.typ — ~/work/a`).
    pub label: String,
}

/// `.typ` files: opening, saving, the recent list and outside changes.
#[module]
pub struct Files;

#[module]
impl Files {
    /// Asks for a `.typ` file with the system's dialog and opens it; `null`
    /// when the user cancels.
    pub async fn open_dialog(sys: System) -> Result<Option<Opened>, String> {
        locate_recent(&sys);
        let picked = pick_paths(
            OpenDialog::files()
                .filter(FileFilter::new("Typst", ["typ"]))
                .button_label("Open"),
        )
        .await
        .map_err(|e| e.to_string())?;
        let Some(path) = picked.and_then(|paths| paths.into_iter().next()) else {
            return Ok(None);
        };
        open(&path).map(Some)
    }

    /// Opens a file of the recent list.
    pub fn open_recent(path: String, sys: System) -> Result<Opened, String> {
        locate_recent(&sys);
        if !load_recent().contains(&path) {
            return Err(format!("{path} isn't in the recent list"));
        }
        open(Path::new(&path))
    }

    /// The recent list, most recent first.
    pub fn recent(sys: System) -> Vec<Recent> {
        locate_recent(&sys);
        let home = std::env::var_os("HOME").map(PathBuf::from);
        load_recent()
            .into_iter()
            .map(|path| Recent {
                label: label(Path::new(&path), home.as_deref()),
                path,
            })
            .collect()
    }

    /// Empties the recent list.
    pub fn clear_recent(sys: System) {
        locate_recent(&sys);
        save_recent(&[]);
    }

    /// Saves `source` to opened file `path`: `"saved"`, or `"changed"` when
    /// the file changed on disk since Mycel last read or wrote it, and
    /// nothing was written (`force` overwrites it).
    pub async fn save(path: String, source: String, force: bool) -> Result<String, String> {
        blocking(move || save(&path, source.as_bytes(), force))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Asks where to save `source` with the system's dialog, saves it there
    /// and opens that file; `null` when the user cancels.
    pub async fn save_as(
        source: String,
        name: String,
        sys: System,
    ) -> Result<Option<Opened>, String> {
        locate_recent(&sys);
        let picked = pick_save_path(
            SaveDialog::new()
                .filter(FileFilter::new("Typst", ["typ"]))
                .file_name(format!("{}.typ", name.trim_end_matches(".typ"))),
        )
        .await
        .map_err(|e| e.to_string())?;
        let Some(path) = picked else { return Ok(None) };
        write_atomically(&path, source.as_bytes())?;
        open(&path).map(Some)
    }

    /// How opened file `path` compares with what Mycel last read or wrote:
    /// `"same"`, `"changed"` or `"missing"`.
    pub fn check(path: String) -> Result<String, String> {
        let _writing = lock(&WRITES);
        let known = known(&path)?;
        let now = read_if_exists(Path::new(&path))?;
        Ok(disk_state(known.as_deref(), now.as_deref()).to_owned())
    }

    /// Opened file `path` read again, as it is on disk now.
    pub fn reload(path: String, sys: System) -> Result<Opened, String> {
        locate_recent(&sys);
        known(&path)?;
        open(Path::new(&path))
    }

    /// Gives engine `engine_id` the files in opened file `path`'s folder that
    /// `source` (its text in the editor) refers to, each at `/` + its path
    /// in the folder, as Typst resolves them from the page (`/doc.typ`).
    /// What the engine was given before and `source` no longer refers to
    /// goes. Returns the files given.
    pub async fn load(engine_id: u32, path: String, source: String) -> Result<Vec<String>, String> {
        known(&path)?;
        let engine = crate::engine(engine_id);
        blocking(move || {
            let file = Path::new(&path);
            let root = file.parent().ok_or("a file without a folder")?;
            let name = file
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let files = referenced_files(root, &name, &source);
            let mut given = Vec::new();
            let mut engine = lock(&engine);
            for rel in &files {
                // Read as the list was made: a file may have gone since.
                let Some(full) = inside(root, rel) else {
                    continue;
                };
                let Ok(bytes) = std::fs::read(&full) else {
                    continue;
                };
                engine
                    .world
                    .set_file(&format!("/{rel}"), bytes)
                    .map_err(|e| e.to_string())?;
                given.push(rel.clone());
            }
            let mut loaded = lock(loaded());
            let before = loaded
                .insert(engine_id, given.iter().cloned().collect())
                .unwrap_or_default();
            for gone in before.difference(&given.iter().cloned().collect()) {
                engine
                    .world
                    .remove_file(&format!("/{gone}"))
                    .map_err(|e| e.to_string())?;
            }
            Ok(given)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Calls `listener` with `"changed"` or `"missing"` whenever opened file
    /// `path` differs from what Mycel last read or wrote (`change`, the one
    /// event), until the returned function is called or what called `on`
    /// goes. Its folder is watched, as editors save by renaming a new file
    /// over the old one.
    pub fn on(
        event: String,
        path: String,
        listener: Callback<String>,
        cx: CallCx<'_>,
    ) -> Result<Stop, String> {
        if event != "change" {
            return Err(format!("no Files event `{event}`"));
        }
        known(&path)?;
        let (sender, mut receiver) = tokio::sync::mpsc::unbounded_channel::<()>();
        let file = PathBuf::from(&path);
        let mut watcher = notify_debouncer_mini::new_debouncer(DEBOUNCE, {
            let file = file.clone();
            move |events: notify_debouncer_mini::DebounceEventResult| {
                use notify_debouncer_mini::DebouncedEventBatch;
                let touched = match events {
                    Ok(DebouncedEventBatch::Events(events)) => {
                        events.iter().any(|e| e.path == file)
                    }
                    // Events were missed (a rescan): compare the bytes anyway.
                    Ok(_) => true,
                    Err(_) => false,
                };
                if touched {
                    let _ = sender.send(());
                }
            }
        })
        .map_err(|e| e.to_string())?;
        let folder = file.parent().ok_or("a file without a folder")?;
        watcher
            .watcher()
            .watch(
                folder,
                notify_debouncer_mini::notify::RecursiveMode::NonRecursive,
            )
            .map_err(|e| e.to_string())?;
        // Stopping drops the watcher with the listener, which drops the
        // sender, which ends the loop.
        let held = Rc::new(RefCell::new(Some((listener, watcher))));
        let watching = Rc::clone(&held);
        cx.start(async move {
            while receiver.recv().await.is_some() {
                let Some(listener) = watching.borrow().as_ref().map(|(l, _)| l.clone()) else {
                    return;
                };
                let state = {
                    let _writing = lock(&WRITES);
                    let known = known(&path).ok().flatten();
                    let now = read_if_exists(Path::new(&path)).ok().flatten();
                    disk_state(known.as_deref(), now.as_deref())
                };
                if state != "same" {
                    listener.post(state.to_owned());
                }
            }
        });
        Ok(Stop::new(move || drop(held.take())))
    }
}

/// Reads the `.typ` at `path`, remembers it as opened and puts it first in
/// the recent list.
fn open(path: &Path) -> Result<Opened, String> {
    let path = std::fs::canonicalize(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let bytes = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    let source = String::from_utf8(bytes.clone())
        .map_err(|_| format!("{} is not a UTF-8 text file", path.display()))?;
    let title = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let root = path.parent().unwrap_or(Path::new("/"));
    let files = referenced_files(root, &name, &source);
    let key = path.display().to_string();
    lock(opened()).insert(key.clone(), Some(bytes));
    remember(&key);
    Ok(Opened {
        path: key,
        title,
        source,
        files,
    })
}

/// What Mycel last read or wrote at opened file `path`.
fn known(path: &str) -> Result<Option<Vec<u8>>, String> {
    lock(opened())
        .get(path)
        .cloned()
        .ok_or_else(|| format!("{path} wasn't opened in Mycel"))
}

fn save(path: &str, data: &[u8], force: bool) -> Result<String, String> {
    let _writing = lock(&WRITES);
    let known = known(path)?;
    let file = Path::new(path);
    if !force && let Some(known) = &known {
        // A deleted file is simply written again.
        if let Some(now) = read_if_exists(file)?
            && now != *known
        {
            return Ok("changed".to_owned());
        }
    }
    write_atomically(file, data)?;
    lock(opened()).insert(path.to_owned(), Some(data.to_vec()));
    Ok("saved".to_owned())
}

/// How the `known` bytes compare with the file's bytes `now` (`None` when
/// it doesn't exist): `"same"`, `"changed"` or `"missing"`.
fn disk_state(known: Option<&[u8]>, now: Option<&[u8]>) -> &'static str {
    match (known, now) {
        (None, _) => "same",
        (Some(_), None) => "missing",
        (Some(known), Some(now)) if known == now => "same",
        (Some(_), Some(_)) => "changed",
    }
}

/// The bytes of `path`, or `None` when it doesn't exist.
fn read_if_exists(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

/// Writes `data` to `path` through a temporary file in the same folder, so
/// a crash never leaves half a file.
fn write_atomically(path: &Path, data: &[u8]) -> Result<(), String> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let temp = path.with_file_name(format!(".{name}.mycel-saving"));
    let result = std::fs::File::create(&temp)
        .and_then(|mut file| {
            file.write_all(data)?;
            file.sync_all()
        })
        .and_then(|()| std::fs::rename(&temp, path));
    if result.is_err() {
        // Best effort: the temporary file is useless now.
        let _ = std::fs::remove_file(&temp);
    }
    result.map_err(|e| format!("{}: {e}", path.display()))
}

/// `rel` joined onto `root`, if it stays inside `root` (lexically: `..` may
/// not climb out, and absolute paths are refused).
fn inside(root: &Path, rel: &str) -> Option<PathBuf> {
    let mut parts: Vec<&std::ffi::OsStr> = Vec::new();
    for component in Path::new(rel).components() {
        match component {
            Component::Normal(part) => parts.push(part),
            Component::CurDir => {}
            Component::ParentDir => {
                parts.pop()?;
            }
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if parts.is_empty() {
        return None;
    }
    Some(
        parts
            .iter()
            .fold(root.to_path_buf(), |path, part| path.join(part)),
    )
}

/// `path` relative to `root` with `/` separators.
fn relative(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let parts: Option<Vec<&str>> = rel.components().map(|c| c.as_os_str().to_str()).collect();
    Some(parts?.join("/"))
}

/// Every string literal in Typst `source` (code and markup): the paths in
/// `image("photo.png")`, `bibliography("refs.bib")`, `include "ch1.typ"`.
fn string_literals(source: &str) -> Vec<String> {
    fn walk(node: &SyntaxNode, out: &mut Vec<String>) {
        if node.kind() == SyntaxKind::Str
            && let Some(s) = node.cast::<ast::Str>()
        {
            out.push(s.get().into());
        }
        for child in node.children() {
            walk(child, out);
        }
    }
    let mut out = Vec::new();
    walk(&typst_syntax::parse(source), &mut out);
    out
}

/// The files in `root` that `main` (named `main_name`, in `root`) refers to
/// through string literals, following referenced `.typ` files too, as Typst
/// resolves them: relative to the referring file, or to `root` when they
/// start with `/`. Only existing regular files inside `root` count, at most
/// [`MAX_FILES`] of up to [`MAX_FILE_BYTES`] each: opening
/// `~/Downloads/x.typ` mustn't take all of Downloads along.
fn referenced_files(root: &Path, main_name: &str, main: &str) -> Vec<String> {
    let Ok(root) = std::fs::canonicalize(root) else {
        return Vec::new();
    };
    let mut found: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::from([main_name.to_owned()]);
    let mut queue: VecDeque<(String, String)> =
        VecDeque::from([(main_name.to_owned(), main.to_owned())]);
    while let Some((file, source)) = queue.pop_front() {
        let dir = file.rsplit_once('/').map_or("", |(dir, _)| dir);
        for literal in string_literals(&source) {
            let rel = match literal.strip_prefix('/') {
                Some(from_root) => from_root.to_owned(),
                None if dir.is_empty() => literal,
                None => format!("{dir}/{literal}"),
            };
            let Some(candidate) = inside(&root, &rel) else {
                continue;
            };
            // Symlinks are followed only when they lead to a file in `root`.
            let Ok(resolved) = std::fs::canonicalize(&candidate) else {
                continue;
            };
            let Some(rel) = relative(&root, &resolved) else {
                continue;
            };
            if seen.contains(&rel) {
                continue;
            }
            let Ok(meta) = std::fs::metadata(&resolved) else {
                continue;
            };
            if !meta.is_file() || meta.len() > MAX_FILE_BYTES {
                continue;
            }
            seen.insert(rel.clone());
            if rel.to_ascii_lowercase().ends_with(".typ")
                && let Ok(text) = std::fs::read_to_string(&resolved)
            {
                queue.push_back((rel.clone(), text));
            }
            found.push(rel);
            if found.len() >= MAX_FILES {
                return found;
            }
        }
    }
    found.sort();
    found
}

static RECENT_FILE: OnceLock<Option<PathBuf>> = OnceLock::new();

/// Finds where the recent list is kept: the app's data folder, which only a
/// call from JS knows (its `System`), so the calls that may touch the list
/// do this first.
fn locate_recent(sys: &System) {
    RECENT_FILE.get_or_init(|| sys.data_dir.as_ref().map(|dir| dir.join("recent.json")));
}

/// Where the recent list is kept, or nowhere (in memory) where there is no
/// data folder, or before [`locate_recent`], as in unit tests.
fn recent_file() -> Option<PathBuf> {
    RECENT_FILE.get().cloned().flatten()
}

fn memory_recent() -> &'static Mutex<Vec<String>> {
    static RECENT: OnceLock<Mutex<Vec<String>>> = OnceLock::new();
    RECENT.get_or_init(Default::default)
}

/// The recent list. An unreadable one counts as empty: losing a
/// convenience list is better than failing.
fn load_recent() -> Vec<String> {
    match recent_file() {
        Some(file) => std::fs::read(file)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default(),
        None => lock(memory_recent()).clone(),
    }
}

fn save_recent(list: &[String]) {
    match recent_file() {
        Some(file) => {
            if let Some(dir) = file.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            if let Ok(json) = serde_json::to_vec(list)
                && let Err(e) = write_atomically(&file, &json)
            {
                log::warn!("the recent list wasn't saved: {e}");
            }
        }
        None => *lock(memory_recent()) = list.to_vec(),
    }
}

/// Puts `path` first in the recent list.
fn remember(path: &str) {
    let mut list = load_recent();
    list.retain(|p| p != path);
    list.insert(0, path.to_owned());
    list.truncate(MAX_RECENT);
    save_recent(&list);
}

/// The list's text for `path`: its name, then its folder with the home
/// folder as `~` and a long one cut to its last two folders, so files of
/// the same name can be told apart (`notes.typ — ~/work/a`).
fn label(path: &Path, home: Option<&Path>) -> String {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let Some(dir) = path.parent() else {
        return name;
    };
    let shown = match home.and_then(|home| dir.strip_prefix(home).ok()) {
        Some(rest) if rest.as_os_str().is_empty() => "~".to_owned(),
        Some(rest) => format!("~/{}", rest.display()),
        None => dir.display().to_string(),
    };
    let shown = if shown.chars().count() > 40 {
        let parts: Vec<&str> = shown.rsplit('/').take(2).collect();
        format!("…/{}/{}", parts.get(1).unwrap_or(&""), parts[0])
    } else {
        shown
    };
    format!("{name} — {shown}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mycel-native-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_document_takes_along_only_the_files_it_refers_to() {
        let dir = folder("refs");
        std::fs::create_dir_all(dir.join("ch")).unwrap();
        std::fs::write(
            dir.join("main.typ"),
            "#include \"ch/one.typ\"\n#image(\"/photo.png\")",
        )
        .unwrap();
        std::fs::write(
            dir.join("ch/one.typ"),
            "#bibliography(\"refs.bib\")\n#image(\"../../escape.png\")",
        )
        .unwrap();
        std::fs::write(dir.join("ch/refs.bib"), "").unwrap();
        std::fs::write(dir.join("photo.png"), "").unwrap();
        std::fs::write(dir.join("unrelated.txt"), "").unwrap();
        let main = std::fs::read_to_string(dir.join("main.typ")).unwrap();
        assert_eq!(
            referenced_files(&dir, "main.typ", &main),
            ["ch/one.typ", "ch/refs.bib", "photo.png"]
        );
    }

    #[test]
    fn a_save_refuses_a_file_changed_on_disk_unless_forced() {
        let dir = folder("save");
        let file = dir.join("doc.typ");
        std::fs::write(&file, "= One").unwrap();
        let opened = open(&file).unwrap();
        assert_eq!(save(&opened.path, b"= Two", false).unwrap(), "saved");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "= Two");
        std::fs::write(&file, "= Theirs").unwrap();
        assert_eq!(save(&opened.path, b"= Mine", false).unwrap(), "changed");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "= Theirs");
        assert_eq!(save(&opened.path, b"= Mine", true).unwrap(), "saved");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "= Mine");
    }

    #[test]
    fn only_opened_files_are_known() {
        assert!(known("/etc/passwd").is_err());
    }

    #[test]
    fn paths_may_not_climb_out_of_the_folder() {
        let root = Path::new("/doc");
        assert_eq!(
            inside(root, "a/../b.png"),
            Some(PathBuf::from("/doc/b.png"))
        );
        assert_eq!(inside(root, "../x"), None);
        assert_eq!(inside(root, "/etc/passwd"), None);
    }

    #[test]
    fn a_label_names_the_file_then_its_folder() {
        let home = Path::new("/home/u");
        assert_eq!(
            label(Path::new("/home/u/work/a/notes.typ"), Some(home)),
            "notes.typ — ~/work/a"
        );
        assert_eq!(
            label(Path::new("/home/u/notes.typ"), Some(home)),
            "notes.typ — ~"
        );
        assert_eq!(
            label(
                Path::new("/srv/some/very/long/path/to/the/reports/q3/notes.typ"),
                Some(home)
            ),
            "notes.typ — …/reports/q3"
        );
    }
}
