//! `.typ` files on disk (desktop only): opening a file as a page linked to
//! it, saving the page back, and native save dialogs for exports.
//!
//! The webview never names a path to write or read on its own. Paths come
//! from a native dialog, the command line or the OS (file association), and
//! Rust remembers them: a file that was opened may have the files it refers
//! to read, and a page linked to a file may write that file and new files
//! next to it, never replacing ones that exist.

use std::collections::{HashMap, HashSet, VecDeque};
use std::io::Write as _;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use tauri::ipc::{Request, Response};
use tauri::{AppHandle, Emitter as _, Manager as _, Runtime, State};
use tauri_plugin_dialog::DialogExt as _;
use typst_syntax::{SyntaxKind, SyntaxNode, ast};

use crate::ipc::{CommandResult, body, header, to_string};
use crate::store::{Link, StoreError, StoreState};

/// Files bigger than this aren't kept with a page (as for imports in the UI).
const MAX_FILE_BYTES: u64 = 25 * 1024 * 1024;
/// At most this many files are taken along with an opened document.
const MAX_FILES: usize = 500;

/// The event telling the UI that files were opened from outside (command
/// line, file manager, a second launch); it then calls `file_take_opened`.
pub const OPENED_EVENT: &str = "files-opened";

/// Errors of file commands.
#[derive(Debug, thiserror::Error)]
pub enum FileError {
    #[error("{path}: {source}")]
    Io {
        path: String,
        source: std::io::Error,
    },
    #[error("{0} is not a UTF-8 text file")]
    NotText(String),
    #[error("{0} wasn't opened in Mycel")]
    NotOpened(String),
    #[error("not a file inside the document's folder: {0}")]
    BadPath(String),
    #[error("this page isn't linked to a file")]
    NotLinked,
    #[error("not a file name: {0}")]
    BadName(String),
    #[error("{0} already exists")]
    Taken(String),
    #[error(transparent)]
    Store(#[from] StoreError),
}

pub(crate) fn io(path: &Path) -> impl FnOnce(std::io::Error) -> FileError + '_ {
    move |source| FileError::Io {
        path: path.display().to_string(),
        source,
    }
}

/// The extension of Mycel's own document file: a zip with `main.typ`, its
/// files and packages, made and read by the UI (`exportBundle`).
pub const BUNDLE_EXTENSION: &str = "mycel";

/// Whether `path` is a `.mycel` file.
pub fn is_bundle(path: &Path) -> bool {
    path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case(BUNDLE_EXTENSION))
}

/// Extensions of documents the UI converts to Typst on import (`.docx`,
/// Markdown). They are only imported as copies, never linked.
pub const CONVERT_EXTENSIONS: [&str; 3] = ["docx", "md", "markdown"];

/// Whether `path` is a document the UI converts (see [`CONVERT_EXTENSIONS`]).
pub fn is_convertible(path: &Path) -> bool {
    path.extension().is_some_and(|ext| CONVERT_EXTENSIONS.iter().any(|c| ext.eq_ignore_ascii_case(c)))
}

/// A `.typ` or `.mycel` file that was opened, for the UI to import (or to
/// find the page already linked to it).
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    /// The absolute path, as links store it.
    pub path: String,
    /// The file name without `.typ`, for the page title.
    pub title: String,
    pub source: String,
    /// Files next to it the document refers to, relative to its folder
    /// (read them with `file_read`).
    pub files: Vec<String>,
    /// A `.mycel` file: `source` and `files` are empty and the UI unpacks
    /// its bytes (`file_opened_bytes`).
    pub bundle: bool,
    /// A `.docx` or Markdown file: `source` and `files` are empty and the UI
    /// converts its bytes (`file_opened_bytes`).
    pub convert: bool,
}

/// Files opened in this session: absolute path → the bytes read then.
#[derive(Default)]
pub struct FilesState {
    opened: Mutex<HashMap<String, Vec<u8>>>,
    /// Opened from outside, waiting for the UI.
    pending: Mutex<Vec<Opened>>,
}

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // Plain maps: a panic elsewhere can't leave them half-updated.
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl FilesState {
    /// Read the `.typ` at `path` and remember it as opened.
    ///
    /// # Errors
    /// If it can't be read or isn't UTF-8.
    pub fn open(&self, path: &Path) -> Result<Opened, FileError> {
        let path = std::fs::canonicalize(path).map_err(io(path))?;
        let bytes = std::fs::read(&path).map_err(io(&path))?;
        let title = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let (bundle, convert) = (is_bundle(&path), is_convertible(&path));
        if bundle || convert {
            let key = path.display().to_string();
            lock(&self.opened).insert(key.clone(), bytes);
            return Ok(Opened { path: key, title, source: String::new(), files: Vec::new(), bundle, convert });
        }
        let source = String::from_utf8(bytes.clone())
            .map_err(|_| FileError::NotText(path.display().to_string()))?;
        let root = path.parent().unwrap_or(Path::new("/"));
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let files = referenced_files(root, &name, &source);
        let key = path.display().to_string();
        lock(&self.opened).insert(key.clone(), bytes);
        Ok(Opened {
            path: key,
            title,
            source,
            files,
            bundle: false,
            convert: false,
        })
    }

    /// Queue files opened from outside for the UI and tell it.
    pub fn open_from_outside<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        paths: impl IntoIterator<Item = PathBuf>,
    ) {
        let mut any = false;
        for path in paths {
            match self.open(&path) {
                Ok(opened) => {
                    crate::recent::record(app, Path::new(&opened.path));
                    lock(&self.pending).push(opened);
                    any = true;
                }
                Err(error) => {
                    log::warn!("couldn't open {}: {error}", path.display());
                    crate::recent::open_failed(app, &path, &error);
                }
            }
        }
        if any && let Err(error) = app.emit(OPENED_EVENT, ()) {
            log::warn!("couldn't tell the UI about opened files: {error}");
        }
    }

    fn opened_bytes(&self, path: &str) -> Result<Vec<u8>, FileError> {
        lock(&self.opened)
            .get(path)
            .cloned()
            .ok_or_else(|| FileError::NotOpened(path.to_owned()))
    }
}

/// `.typ` and `.mycel` files among command-line arguments (relative to `cwd`).
pub fn typ_arguments(args: &[String], cwd: &Path) -> Vec<PathBuf> {
    args.iter()
        .skip(1)
        .filter(|arg| {
            let ext = Path::new(arg).extension();
            !arg.starts_with('-')
                && ext.is_some_and(|e| e.eq_ignore_ascii_case("typ") || e.eq_ignore_ascii_case(BUNDLE_EXTENSION))
        })
        .map(|arg| cwd.join(arg))
        .filter(|path| path.is_file())
        .collect()
}

/// `rel` joined onto `root`, if it stays inside `root` (lexically: `..` may
/// not climb out, and absolute paths are refused).
pub(crate) fn inside(root: &Path, rel: &str) -> Option<PathBuf> {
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

/// Every string literal in Typst `source` (code and markup), e.g. the paths
/// in `image("photo.png")`, `bibliography("refs.bib")`, `include "ch1.typ"`.
pub(crate) fn string_literals(source: &str) -> Vec<String> {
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
/// through string literals, following referenced `.typ` files too. Paths
/// resolve as Typst resolves them: relative to the referring file, or to
/// `root` when they start with `/`. Only existing regular files inside
/// `root` count, at most [`MAX_FILES`] of up to [`MAX_FILE_BYTES`] each.
/// This takes along what a document uses without the rest of its folder
/// (opening `~/Downloads/x.typ` mustn't import all of Downloads).
#[must_use]
pub fn referenced_files(root: &Path, main_name: &str, main: &str) -> Vec<String> {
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

/// Write `data` to `path` through a temporary file in the same folder, so a
/// crash never leaves half a file.
pub(crate) fn write_atomically(path: &Path, data: &[u8]) -> Result<(), FileError> {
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
    result.map_err(io(path))
}

/// The outcome of a save.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SaveOutcome {
    Saved,
    /// The file changed on disk since Mycel last read or wrote it; nothing
    /// was written. Saving again with `force` overwrites it.
    Changed,
}

/// Save page `page_id` to its linked file: `data` is what is written (the
/// source for a `.typ`, the zip for a `.mycel`), `source` what the page's
/// Typst was then (to tell later whether it has unsaved changes).
///
/// # Errors
/// If the page isn't linked, or on read/write/database errors.
pub fn save_linked(
    store: &crate::store::Store,
    page_id: &str,
    data: &[u8],
    source: &str,
    force: bool,
) -> Result<SaveOutcome, FileError> {
    let _writing = lock(&LINK_WRITES);
    let link = store.link(page_id)?.ok_or(FileError::NotLinked)?;
    let path = PathBuf::from(&link.path);
    if !force && let Some(known) = &link.disk {
        // A deleted file is simply written again.
        match std::fs::read(&path) {
            Ok(now) if &now != known => return Ok(SaveOutcome::Changed),
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(io(&path)(e)),
        }
    }
    write_atomically(&path, data)?;
    store.set_link(
        page_id,
        &Link {
            path: link.path,
            disk: Some(data.to_vec()),
            saved: source.to_owned(),
        },
    )?;
    Ok(SaveOutcome::Saved)
}

/// Held while a linked file is written and its link updated (and while a
/// link is checked or re-recorded), so a check never sees the new file next
/// to the old link: Mycel's own saves must never look like outside changes.
pub(crate) static LINK_WRITES: Mutex<()> = Mutex::new(());

/// How a linked file compares with what Mycel last read or wrote.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DiskState {
    /// The same bytes (or nothing to compare against yet).
    Same,
    /// Different bytes.
    Changed,
    /// The file is gone.
    Missing,
}

/// Compare the `known` bytes (`Link.disk`) with the file's bytes `now`
/// (`None` when it doesn't exist). Without known bytes, such as after a
/// "Save as" that hasn't written yet, there is nothing to differ from.
#[must_use]
pub fn disk_state(known: Option<&[u8]>, now: Option<&[u8]>) -> DiskState {
    match (known, now) {
        (None, _) => DiskState::Same,
        (Some(_), None) => DiskState::Missing,
        (Some(known), Some(now)) if known == now => DiskState::Same,
        (Some(_), Some(_)) => DiskState::Changed,
    }
}

/// The bytes of `path`, or `None` when it doesn't exist.
pub(crate) fn read_if_exists(path: &Path) -> Result<Option<Vec<u8>>, FileError> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(io(path)(e)),
    }
}

/// How page `page_id`'s linked file compares with what Mycel last read or
/// wrote; `None` when the page isn't linked.
///
/// # Errors
/// If the file can't be read (other than being absent) or on database errors.
pub fn check_link(
    store: &crate::store::Store,
    page_id: &str,
) -> Result<Option<DiskState>, FileError> {
    let _writing = lock(&LINK_WRITES);
    let Some(link) = store.link(page_id)? else {
        return Ok(None);
    };
    let now = read_if_exists(Path::new(&link.path))?;
    let state = disk_state(link.disk.as_deref(), now.as_deref());
    // An edited chapter or bibliography changes the page as much as its main file.
    if state == DiskState::Same && !crate::project::changed_files(store, page_id)?.is_empty() {
        return Ok(Some(DiskState::Changed));
    }
    Ok(Some(state))
}

/// Keep Mycel's version of page `page_id` over what is on disk now: the file
/// as it is becomes the known one, so the next save overwrites it without
/// asking, and `saved` becomes the file's text, so the page shows as unsaved
/// until then. A file that is gone is known as absent (a save writes it).
///
/// # Errors
/// If the page isn't linked, the file can't be read, or on database errors.
pub fn keep_linked(store: &crate::store::Store, page_id: &str) -> Result<(), FileError> {
    let _writing = lock(&LINK_WRITES);
    let link = store.link(page_id)?.ok_or(FileError::NotLinked)?;
    let now = read_if_exists(Path::new(&link.path))?;
    let saved = now
        .as_deref()
        .map(|bytes| String::from_utf8_lossy(bytes).into_owned())
        .unwrap_or_default();
    store.set_link(
        page_id,
        &Link {
            path: link.path,
            disk: now,
            saved,
        },
    )?;
    crate::project::know_current_files(store, page_id)?;
    Ok(())
}

/// Read page `page_id`'s linked file again, for the UI to load into the
/// page (then `link_opened` records it).
///
/// # Errors
/// If the page isn't linked, or the file can't be read or isn't UTF-8.
pub fn reload_linked(
    files: &FilesState,
    store: &crate::store::Store,
    page_id: &str,
) -> Result<Opened, FileError> {
    let link = store.link(page_id)?.ok_or(FileError::NotLinked)?;
    files.open(Path::new(&link.path))
}

/// Which of `paths` (relative to the linked file's folder) don't exist yet.
///
/// # Errors
/// If the page isn't linked or a path leaves the folder.
pub fn missing_files(
    store: &crate::store::Store,
    page_id: &str,
    paths: &[String],
) -> Result<Vec<String>, FileError> {
    let root = linked_folder(store, page_id)?;
    let mut missing = Vec::new();
    for rel in paths {
        let path = inside(&root, rel).ok_or_else(|| FileError::BadPath(rel.clone()))?;
        if std::fs::symlink_metadata(&path).is_err() {
            missing.push(rel.clone());
        }
    }
    Ok(missing)
}

/// Write a new file next to the linked file. An existing file is never
/// replaced; returns whether it was written.
///
/// # Errors
/// If the page isn't linked, the path leaves the folder, or on write errors.
pub fn write_new_file(
    store: &crate::store::Store,
    page_id: &str,
    rel: &str,
    data: &[u8],
) -> Result<bool, FileError> {
    let root = linked_folder(store, page_id)?;
    let path = inside(&root, rel).ok_or_else(|| FileError::BadPath(rel.to_owned()))?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(io(dir))?;
    }
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
    {
        Ok(mut file) => file.write_all(data).map_err(io(&path)).map(|()| true),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
        Err(e) => Err(io(&path)(e)),
    }
}

pub(crate) fn linked_folder(store: &crate::store::Store, page_id: &str) -> Result<PathBuf, FileError> {
    let link = store.link(page_id)?.ok_or(FileError::NotLinked)?;
    Ok(Path::new(&link.path)
        .parent()
        .unwrap_or(Path::new("/"))
        .to_path_buf())
}

// ---- Commands ---------------------------------------------------------------

/// Run `f` on a blocking thread (file system, dialogs, SQLite).
pub(crate) async fn blocking<T, F>(f: F) -> CommandResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, FileError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || f().map_err(to_string))
        .await
        .map_err(|e| format!("file task failed: {e}"))?
}

/// Pick a `.typ` file to open; `None` when cancelled. The file goes on the
/// Open Recent list unless `for_import` (a copy is made, nothing is linked).
/// An import also offers `.docx` and Markdown, which the UI converts.
#[tauri::command]
pub async fn file_open_dialog<R: Runtime>(
    app: AppHandle<R>,
    for_import: Option<bool>,
) -> CommandResult<Option<Opened>> {
    let for_import = for_import == Some(true);
    blocking(move || {
        let dialog = app.dialog().file();
        let dialog = if for_import {
            let mut extensions = vec![BUNDLE_EXTENSION, "typ"];
            extensions.extend(CONVERT_EXTENSIONS);
            // All of them first, then one type each, picked in the dialog.
            dialog
                .add_filter("Mycel, Typst, Word or Markdown document", &extensions)
                .add_filter("Typst or Mycel document", &["typ", BUNDLE_EXTENSION])
                .add_filter("Word document", &["docx"])
                .add_filter("Markdown", &["md", "markdown"])
        } else {
            dialog.add_filter("Mycel or Typst document", &[BUNDLE_EXTENSION, "typ"])
        };
        let Some(picked) = dialog.blocking_pick_file() else {
            return Ok(None);
        };
        let path = picked
            .into_path()
            .map_err(|e| FileError::BadPath(e.to_string()))?;
        let opened = app.state::<FilesState>().open(&path)?;
        if !for_import {
            crate::recent::record(&app, Path::new(&opened.path));
        }
        Ok(Some(opened))
    })
    .await
}

/// Files opened from outside since the last call.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes command state by value"
)]
pub fn file_take_opened(state: State<'_, FilesState>) -> Vec<Opened> {
    std::mem::take(&mut *lock(&state.pending))
}

/// A file next to an opened `.typ` (`path` header: the `.typ`, `rel`: the
/// file relative to its folder).
#[tauri::command]
pub async fn file_read(
    state: State<'_, FilesState>,
    request: Request<'_>,
) -> CommandResult<Response> {
    let (path, rel) = (header(&request, "path")?, header(&request, "rel")?);
    state.opened_bytes(&path).map_err(to_string)?;
    blocking(move || {
        let root = Path::new(&path).parent().unwrap_or(Path::new("/"));
        let file = inside(root, &rel).ok_or_else(|| FileError::BadPath(rel.clone()))?;
        std::fs::read(&file).map(Response::new).map_err(io(&file))
    })
    .await
}

/// The file page `page_id` is linked to.
#[tauri::command]
pub async fn link_get(
    store: State<'_, StoreState>,
    page_id: String,
) -> CommandResult<Option<Link>> {
    crate::store::with_store(&store, move |s| s.link(&page_id)).await
}

/// The page linked to a file, and whether the file changed since Mycel
/// last read or wrote it.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundLink {
    pub page_id: String,
    pub changed: bool,
}

/// The page linked to the opened file `path`.
#[tauri::command]
pub async fn link_find(
    files: State<'_, FilesState>,
    store: State<'_, StoreState>,
    path: String,
) -> CommandResult<Option<FoundLink>> {
    let now = files.opened_bytes(&path).map_err(to_string)?;
    crate::store::with_store(&store, move |s| {
        let Some(page_id) = s.page_for_path(&path)? else {
            return Ok(None);
        };
        let changed = s
            .link(&page_id)?
            .and_then(|link| link.disk)
            .is_some_and(|disk| disk != now);
        Ok(Some(FoundLink { page_id, changed }))
    })
    .await
}

/// Link page `page_id` to the opened file `path`, as it was read; `saved`
/// is the page's source right after importing it.
#[tauri::command]
pub async fn link_opened(
    files: State<'_, FilesState>,
    store: State<'_, StoreState>,
    page_id: String,
    path: String,
    saved: String,
) -> CommandResult<()> {
    let disk = files.opened_bytes(&path).map_err(to_string)?;
    let link = Link {
        path,
        disk: Some(disk),
        saved,
    };
    crate::store::with_store(&store, move |s| s.set_link(&page_id, &link)).await
}

/// How page `page_id`'s file compares with what Mycel last read or wrote
/// (`None` when the page isn't linked).
#[tauri::command]
pub async fn link_check(
    store: State<'_, StoreState>,
    page_id: String,
) -> CommandResult<Option<DiskState>> {
    let store = Arc::clone(&store.0);
    blocking(move || check_link(&store, &page_id)).await
}

/// Keep Mycel's version of page `page_id` over the file's changed content:
/// the file as it is now counts as known, so the next save overwrites it.
#[tauri::command]
pub async fn link_keep(store: State<'_, StoreState>, page_id: String) -> CommandResult<()> {
    let store = Arc::clone(&store.0);
    blocking(move || keep_linked(&store, &page_id)).await
}

/// Read page `page_id`'s file again to load it into the page (follow with
/// `link_opened` once it is imported).
#[tauri::command]
pub async fn link_reload<R: Runtime>(
    app: AppHandle<R>,
    page_id: String,
) -> CommandResult<Opened> {
    blocking(move || {
        let store = Arc::clone(&app.state::<StoreState>().0);
        reload_linked(&app.state::<FilesState>(), &store, &page_id)
    })
    .await
}

/// Save page `page_id` to its file (`force` header `1` overwrites a file
/// that changed on disk).
#[tauri::command]
pub async fn file_save(
    store: State<'_, StoreState>,
    request: Request<'_>,
) -> CommandResult<SaveOutcome> {
    let page_id = header(&request, "page")?;
    let force = header(&request, "force")? == "1";
    let bundle = header(&request, "format").is_ok_and(|format| format == BUNDLE_EXTENSION);
    let body = body(&request)?;
    let (data, source) = if bundle { split_bundle_body(&body)? } else {
        let source = String::from_utf8(body.clone()).map_err(to_string)?;
        (body, source)
    };
    let store = Arc::clone(&store.0);
    blocking(move || save_linked(&store, &page_id, &data, &source, force)).await
}

/// A `.mycel` save's body: the source's length (4 bytes, little-endian),
/// the source, then the zip to write.
fn split_bundle_body(body: &[u8]) -> CommandResult<(Vec<u8>, String)> {
    let length = body.get(..4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    let source_end = length.map(|length| 4 + length).filter(|end| *end <= body.len());
    let Some(end) = source_end else { return Err("a .mycel save needs its source first".to_owned()) };
    let source = String::from_utf8(body[4..end].to_vec()).map_err(to_string)?;
    Ok((body[end..].to_vec(), source))
}

/// Rename page `page_id`'s file to `name` in the same folder, keeping its
/// extension, and move the link with it. Returns the new path.
///
/// # Errors
/// [`FileError::NotLinked`] for a page without a file, [`FileError::BadName`]
/// for a name with a path separator or another extension,
/// [`FileError::Taken`] when a file of that name exists (nothing is
/// replaced), and I/O or store errors.
pub fn rename_linked(
    store: &crate::store::Store,
    page_id: &str,
    name: &str,
) -> Result<PathBuf, FileError> {
    // Not while a save writes the file.
    let _writing = lock(&LINK_WRITES);
    let link = store.link(page_id)?.ok_or(FileError::NotLinked)?;
    let from = PathBuf::from(&link.path);
    let bad = || FileError::BadName(name.to_owned());
    let named = Path::new(name);
    // One plain name: no folders, not `.` or `..` (those have no `file_name`).
    let plain = !name.contains(['/', '\\']) && named.file_name() == Some(std::ffi::OsStr::new(name));
    let same_kind = named.extension().map(std::ffi::OsStr::to_ascii_lowercase)
        == from.extension().map(std::ffi::OsStr::to_ascii_lowercase);
    if !plain || !same_kind || named.file_stem().is_none_or(std::ffi::OsStr::is_empty) {
        return Err(bad());
    }
    let to = from.with_file_name(name);
    if to == from {
        return Ok(to);
    }
    // `rename` replaces an existing file; refuse instead. On a case-insensitive
    // disk a change of case finds the file itself, which is allowed.
    if to.exists() && to.canonicalize().ok() != from.canonicalize().ok() {
        return Err(FileError::Taken(name.to_owned()));
    }
    std::fs::rename(&from, &to).map_err(io(&from))?;
    store.move_link(page_id, &to.display().to_string())?;
    Ok(to)
}

/// Rename page `page_id`'s file to `name` (same folder and extension) and
/// keep it linked. Returns the new path.
#[tauri::command]
pub async fn link_rename<R: Runtime>(
    app: AppHandle<R>,
    store: State<'_, StoreState>,
    page_id: String,
    name: String,
) -> CommandResult<String> {
    let store = Arc::clone(&store.0);
    blocking(move || {
        let path = rename_linked(&store, &page_id, &name)?;
        crate::recent::record(&app, &path);
        Ok(path.display().to_string())
    })
    .await
}

/// Forget page `page_id`'s link (it becomes a workspace page); the file stays.
#[tauri::command]
pub async fn link_remove(store: State<'_, StoreState>, page_id: String) -> CommandResult<()> {
    crate::store::with_store(&store, move |s| s.remove_link(&page_id)).await
}

/// Show the folder holding `path` in the system's file manager.
#[tauri::command]
pub async fn file_reveal(path: String) -> CommandResult<()> {
    blocking(move || {
        let path = PathBuf::from(&path);
        let folder = path.parent().unwrap_or(Path::new("/")).to_path_buf();
        #[cfg(target_os = "macos")]
        let spawned = std::process::Command::new("open").arg("-R").arg(&path).spawn();
        #[cfg(target_os = "windows")]
        let spawned = std::process::Command::new("explorer").arg(format!("/select,{}", path.display())).spawn();
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        let spawned = std::process::Command::new("xdg-open").arg(&folder).spawn();
        spawned.map(drop).map_err(io(&folder))
    })
    .await
}

/// The bytes of a file opened this session (a `.mycel` for the UI to unpack).
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
pub fn file_opened_bytes(state: State<'_, FilesState>, path: String) -> CommandResult<Response> {
    state.opened_bytes(&path).map(Response::new).map_err(to_string)
}

/// Which of the page's files are missing next to its linked file.
#[tauri::command]
pub async fn file_missing(
    store: State<'_, StoreState>,
    page_id: String,
    paths: Vec<String>,
) -> CommandResult<Vec<String>> {
    let store = Arc::clone(&store.0);
    blocking(move || missing_files(&store, &page_id, &paths)).await
}

/// Write one of the page's files next to its linked file, unless one exists.
#[tauri::command]
pub async fn file_write_new(
    store: State<'_, StoreState>,
    request: Request<'_>,
) -> CommandResult<bool> {
    let (page_id, rel, data) = (
        header(&request, "page")?,
        header(&request, "rel")?,
        body(&request)?,
    );
    let store = Arc::clone(&store.0);
    blocking(move || write_new_file(&store, &page_id, &rel, &data)).await
}

/// Choose where to save page `page_id` and link it there (the save itself
/// follows with `file_save`). `None` when cancelled.
#[tauri::command]
pub async fn file_save_as_dialog<R: Runtime>(
    app: AppHandle<R>,
    store: State<'_, StoreState>,
    page_id: String,
    name: String,
) -> CommandResult<Option<String>> {
    let store = Arc::clone(&store.0);
    blocking(move || {
        let Some(picked) = app
            .dialog()
            .file()
            .add_filter("Mycel document", &[BUNDLE_EXTENSION])
            .add_filter("Typst document", &["typ"])
            .set_file_name(name)
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = picked
            .into_path()
            .map_err(|e| FileError::BadPath(e.to_string()))?;
        // The dialog already asked before replacing an existing file, so
        // there is nothing on disk to protect: `disk` stays empty.
        let path = path.display().to_string();
        store.set_link(
            &page_id,
            &Link {
                path: path.clone(),
                disk: None,
                saved: String::new(),
            },
        )?;
        crate::recent::record(&app, Path::new(&path));
        Ok(Some(path))
    })
    .await
}

/// Save bytes (a PDF, `.typ`, `.zip` or page file) where the user chooses;
/// `name` header: the suggested file name. Returns the path, or `None` when
/// cancelled.
#[tauri::command]
pub async fn file_save_bytes<R: Runtime>(
    app: AppHandle<R>,
    request: Request<'_>,
) -> CommandResult<Option<String>> {
    let (name, data) = (header(&request, "name")?, body(&request)?);
    blocking(move || {
        let mut dialog = app.dialog().file().set_file_name(&name);
        if let Some((_, ext)) = name.rsplit_once('.') {
            dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
        }
        let Some(picked) = dialog.blocking_save_file() else {
            return Ok(None);
        };
        let path = picked
            .into_path()
            .map_err(|e| FileError::BadPath(e.to_string()))?;
        write_atomically(&path, &data)?;
        Ok(Some(path.display().to_string()))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Store;

    /// A fresh folder under the system's temp directory.
    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mycel-files-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn inside_should_refuse_paths_that_climb_out() {
        assert_eq!(inside(Path::new("/doc"), "a/../../etc/passwd"), None);
    }

    #[test]
    fn inside_should_resolve_parent_segments_within_the_root() {
        assert_eq!(
            inside(Path::new("/doc"), "a/../b.png"),
            Some(PathBuf::from("/doc/b.png"))
        );
    }

    #[test]
    fn inside_should_refuse_absolute_paths() {
        assert_eq!(inside(Path::new("/doc"), "/etc/passwd"), None);
    }

    #[test]
    fn referenced_files_should_follow_includes_and_skip_unreferenced_files() {
        let dir = folder("refs");
        std::fs::create_dir_all(dir.join("chapters/img")).unwrap();
        std::fs::write(
            dir.join("chapters/one.typ"),
            "#image(\"img/a.png\")\n#read(\"/refs.bib\")",
        )
        .unwrap();
        std::fs::write(dir.join("chapters/img/a.png"), b"png").unwrap();
        std::fs::write(dir.join("refs.bib"), b"bib").unwrap();
        std::fs::write(dir.join("unrelated.pdf"), b"pdf").unwrap();
        let main = "#include \"chapters/one.typ\"\n#let x = \"not-a-file\"\nText \"quoted.png\"";
        let found = referenced_files(&dir, "main.typ", main);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(
            found,
            ["chapters/img/a.png", "chapters/one.typ", "refs.bib"]
        );
    }

    #[test]
    fn save_linked_should_report_a_change_on_disk_without_writing() {
        let dir = folder("changed");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "theirs").unwrap();
        let store = Store::in_memory().unwrap();
        let link = Link {
            path: path.display().to_string(),
            disk: Some(b"original".to_vec()),
            saved: String::new(),
        };
        store.set_link("p", &link).unwrap();
        let outcome = save_linked(&store, "p", b"mine", "mine", false).unwrap();
        let on_disk = std::fs::read_to_string(&path).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(
            (outcome, on_disk.as_str()),
            (SaveOutcome::Changed, "theirs")
        );
    }

    #[test]
    fn save_linked_should_write_and_remember_the_source_when_unchanged() {
        let dir = folder("saved");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "original").unwrap();
        let store = Store::in_memory().unwrap();
        let link = Link {
            path: path.display().to_string(),
            disk: Some(b"original".to_vec()),
            saved: String::new(),
        };
        store.set_link("p", &link).unwrap();
        save_linked(&store, "p", b"mine", "mine", false).unwrap();
        let on_disk = std::fs::read_to_string(&path).unwrap();
        let saved = store.link("p").unwrap().map(|l| l.saved);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!((on_disk.as_str(), saved.as_deref()), ("mine", Some("mine")));
    }

    /// A store with page `p` linked to `name` in a fresh folder holding `text`.
    fn linked(folder_name: &str, name: &str, text: &str) -> (PathBuf, Store) {
        let dir = folder(folder_name);
        std::fs::write(dir.join(name), text).unwrap();
        let store = Store::in_memory().unwrap();
        let link = Link {
            path: dir.join(name).display().to_string(),
            disk: Some(text.as_bytes().to_vec()),
            saved: text.to_owned(),
        };
        store.set_link("p", &link).unwrap();
        (dir, store)
    }

    #[test]
    fn rename_linked_should_move_the_file_and_its_link() {
        let (dir, store) = linked("rename", "old.mycel", "zip");
        let to = rename_linked(&store, "p", "New name.mycel").unwrap();
        let link = store.link("p").unwrap().unwrap();
        let state = (
            to == dir.join("New name.mycel"),
            link.path == to.display().to_string(),
            std::fs::read_to_string(&to).ok(),
            dir.join("old.mycel").exists(),
            link.disk,
        );
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(state, (true, true, Some("zip".to_owned()), false, Some(b"zip".to_vec())));
    }

    #[test]
    fn rename_linked_should_not_replace_an_existing_file() {
        let (dir, store) = linked("rename-taken", "a.typ", "mine");
        std::fs::write(dir.join("b.typ"), "theirs").unwrap();
        let result = rename_linked(&store, "p", "b.typ");
        let kept = std::fs::read_to_string(dir.join("b.typ")).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(matches!(result, Err(FileError::Taken(_))) && kept == "theirs");
    }

    #[test]
    fn rename_linked_should_refuse_folders_and_other_extensions() {
        let (dir, store) = linked("rename-bad", "a.typ", "mine");
        let refused = ["b.mycel", "sub/b.typ", "../b.typ", ".typ", ".."]
            .iter()
            .all(|name| matches!(rename_linked(&store, "p", name), Err(FileError::BadName(_))));
        let untouched = dir.join("a.typ").exists();
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(refused && untouched);
    }

    #[test]
    fn write_new_file_should_not_replace_an_existing_file() {
        let dir = folder("new");
        std::fs::write(dir.join("a.png"), b"theirs").unwrap();
        let store = Store::in_memory().unwrap();
        let link = Link {
            path: dir.join("doc.typ").display().to_string(),
            disk: None,
            saved: String::new(),
        };
        store.set_link("p", &link).unwrap();
        let wrote = (
            write_new_file(&store, "p", "a.png", b"mine").unwrap(),
            write_new_file(&store, "p", "assets/b.png", b"mine").unwrap(),
        );
        let kept = std::fs::read(dir.join("a.png")).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!((wrote, kept), ((false, true), b"theirs".to_vec()));
    }

    #[test]
    fn disk_state_should_be_same_when_bytes_match() {
        assert_eq!(
            disk_state(Some(b"a"), Some(b"a")),
            DiskState::Same
        );
    }

    #[test]
    fn disk_state_should_be_changed_when_bytes_differ() {
        assert_eq!(
            disk_state(Some(b"a"), Some(b"b")),
            DiskState::Changed
        );
    }

    #[test]
    fn disk_state_should_be_missing_when_the_file_is_gone() {
        assert_eq!(disk_state(Some(b"a"), None), DiskState::Missing);
    }

    #[test]
    fn disk_state_should_be_same_when_nothing_is_known_yet() {
        assert_eq!(disk_state(None, Some(b"a")), DiskState::Same);
    }

    #[test]
    fn check_link_should_be_same_right_after_a_save() {
        let dir = folder("check-saved");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "original").unwrap();
        let store = Store::in_memory().unwrap();
        let link = Link {
            path: path.display().to_string(),
            disk: Some(b"original".to_vec()),
            saved: String::new(),
        };
        store.set_link("p", &link).unwrap();
        save_linked(&store, "p", b"mine", "mine", false).unwrap();
        let state = check_link(&store, "p").unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(state, Some(DiskState::Same));
    }

    #[test]
    fn check_link_should_be_changed_when_the_file_was_edited_outside() {
        let dir = folder("check-changed");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "theirs").unwrap();
        let store = Store::in_memory().unwrap();
        let link = Link {
            path: path.display().to_string(),
            disk: Some(b"original".to_vec()),
            saved: String::new(),
        };
        store.set_link("p", &link).unwrap();
        let state = check_link(&store, "p").unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(state, Some(DiskState::Changed));
    }

    #[test]
    fn check_link_should_be_none_when_the_page_is_not_linked() {
        let store = Store::in_memory().unwrap();
        assert_eq!(check_link(&store, "p").unwrap(), None);
    }

    #[test]
    fn keep_linked_should_make_the_next_save_overwrite_without_asking() {
        let dir = folder("keep");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "theirs").unwrap();
        let store = Store::in_memory().unwrap();
        let link = Link {
            path: path.display().to_string(),
            disk: Some(b"original".to_vec()),
            saved: "original".to_owned(),
        };
        store.set_link("p", &link).unwrap();
        keep_linked(&store, "p").unwrap();
        let state = check_link(&store, "p").unwrap();
        let outcome = save_linked(&store, "p", b"mine", "mine", false).unwrap();
        let on_disk = std::fs::read_to_string(&path).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(
            (state, outcome, on_disk.as_str()),
            (Some(DiskState::Same), SaveOutcome::Saved, "mine")
        );
    }

    #[test]
    fn keep_linked_should_mark_the_page_unsaved_by_recording_the_disk_text() {
        let dir = folder("keep-saved");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "theirs").unwrap();
        let store = Store::in_memory().unwrap();
        let link = Link {
            path: path.display().to_string(),
            disk: Some(b"original".to_vec()),
            saved: "original".to_owned(),
        };
        store.set_link("p", &link).unwrap();
        keep_linked(&store, "p").unwrap();
        let saved = store.link("p").unwrap().map(|l| l.saved);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(saved.as_deref(), Some("theirs"));
    }

    #[test]
    fn reload_linked_should_read_the_file_and_known_bytes_for_the_relink() {
        let dir = folder("reload");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "theirs").unwrap();
        let store = Store::in_memory().unwrap();
        let link = Link {
            path: path.display().to_string(),
            disk: Some(b"original".to_vec()),
            saved: String::new(),
        };
        store.set_link("p", &link).unwrap();
        let files = FilesState::default();
        let opened = reload_linked(&files, &store, "p").unwrap();
        let known = files.opened_bytes(&opened.path).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!((opened.source.as_str(), known), ("theirs", b"theirs".to_vec()));
    }

    #[test]
    fn typ_arguments_should_take_existing_typ_files_only() {
        let dir = folder("args");
        std::fs::write(dir.join("a.typ"), "").unwrap();
        let args = ["mycel", "--flag", "a.typ", "missing.typ", "notes.txt"].map(str::to_owned);
        let found = typ_arguments(&args, &dir);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(found, [dir.join("a.typ")]);
    }

    #[test]
    fn typ_arguments_should_take_mycel_files_too() {
        let dir = folder("args-mycel");
        std::fs::write(dir.join("b.mycel"), "").unwrap();
        let args = ["mycel", "b.mycel"].map(str::to_owned);
        let found = typ_arguments(&args, &dir);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(found, [dir.join("b.mycel")]);
    }

    #[test]
    fn open_should_hand_a_mycel_file_over_as_bytes() {
        let dir = folder("open-mycel");
        std::fs::write(dir.join("doc.mycel"), b"PK\x03\x04zip").unwrap();
        let files = FilesState::default();
        let opened = files.open(&dir.join("doc.mycel")).unwrap();
        let bytes = files.opened_bytes(&opened.path).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(opened.bundle && opened.source.is_empty() && opened.title == "doc");
        assert_eq!(bytes, b"PK\x03\x04zip");
    }

    #[test]
    fn open_should_hand_a_docx_over_as_bytes_to_convert() {
        let dir = folder("open-docx");
        std::fs::write(dir.join("Report.DOCX"), b"PK\x03\x04docx").unwrap();
        let files = FilesState::default();
        let opened = files.open(&dir.join("Report.DOCX")).unwrap();
        let bytes = files.opened_bytes(&opened.path).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(opened.convert && !opened.bundle && opened.source.is_empty() && opened.title == "Report");
        assert_eq!(bytes, b"PK\x03\x04docx");
    }

    #[test]
    fn split_bundle_body_should_separate_source_and_zip() {
        let mut body = 5u32.to_le_bytes().to_vec();
        body.extend_from_slice(b"= Hi\nPKzip");
        assert_eq!(split_bundle_body(&body), Ok((b"PKzip".to_vec(), "= Hi\n".to_owned())));
    }

    #[test]
    fn split_bundle_body_should_reject_a_short_body() {
        assert!(split_bundle_body(&[9, 0, 0, 0, b'x']).is_err());
    }
}
