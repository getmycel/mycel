//! A linked page's other files on disk (chapters, bibliographies, images next
//! to its main `.typ`), and local folders of Typst projects (desktop only).
//!
//! The main file keeps its own link ([`crate::store::Link`]). Each other
//! file is remembered as Mycel last read or wrote it (`link_files`), so a
//! save never overwrites a file someone changed outside Mycel without asking,
//! and the watcher can tell such a change from Mycel's own writes.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::ipc::Request;
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_dialog::DialogExt as _;

use crate::files::{
    FileError, LINK_WRITES, SaveOutcome, blocking, inside, io, linked_folder, lock, read_if_exists,
    string_literals, write_atomically,
};
use crate::ipc::{CommandResult, body, header};
use crate::store::{Store, StoreState};

/// `rel` inside `root`, refusing paths that climb out, and folders that
/// already exist but lead out of `root` through a symbolic link.
fn inside_real(root: &Path, rel: &str) -> Result<PathBuf, FileError> {
    let bad = || FileError::BadPath(rel.to_owned());
    let path = inside(root, rel).ok_or_else(bad)?;
    let real_root = std::fs::canonicalize(root).map_err(io(root))?;
    // The deepest folder that exists already decides where the file lands.
    let mut dir = path.parent();
    while let Some(d) = dir {
        if d.exists() {
            break;
        }
        dir = d.parent();
    }
    if let Some(d) = dir {
        let resolved = std::fs::canonicalize(d).map_err(io(d))?;
        if !resolved.starts_with(&real_root) {
            return Err(bad());
        }
    }
    // A link in the file's own place would be followed by readers.
    if std::fs::symlink_metadata(&path).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return Err(bad());
    }
    Ok(path)
}

/// The files of page `page_id` that differ on disk from what Mycel last read
/// or wrote, or are gone. Call it holding `LINK_WRITES` (as `check_link`
/// does), so Mycel's own writes are never half seen.
///
/// # Errors
/// If the page isn't linked, a file can't be read, or on database errors.
pub fn changed_files(store: &Store, page_id: &str) -> Result<Vec<String>, FileError> {
    let known = store.link_files(page_id)?;
    if known.is_empty() {
        return Ok(Vec::new());
    }
    let root = linked_folder(store, page_id)?;
    let mut changed = Vec::new();
    for (rel, disk) in known {
        let Some(path) = inside(&root, &rel) else { continue };
        if read_if_exists(&path)?.as_deref() != Some(disk.as_slice()) {
            changed.push(rel);
        }
    }
    Ok(changed)
}

/// Take the files of page `page_id` as they are on disk now as the known
/// ones (keeping Mycel's version: the next save overwrites them without
/// asking). Files that are gone are forgotten. Call it holding `LINK_WRITES`.
///
/// # Errors
/// If the page isn't linked, a file can't be read, or on database errors.
pub fn know_current_files(store: &Store, page_id: &str) -> Result<(), FileError> {
    let rels: Vec<String> = store.link_files(page_id)?.into_iter().map(|(rel, _)| rel).collect();
    record_files(store, page_id, &rels)
}

/// Record `rels` (relative to the linked file's folder) as they are on disk
/// now, replacing what was known; missing or unsafe paths are left out.
fn record_files(store: &Store, page_id: &str, rels: &[String]) -> Result<(), FileError> {
    let root = linked_folder(store, page_id)?;
    let mut files = Vec::new();
    for rel in rels {
        let Ok(path) = inside_real(&root, rel) else { continue };
        if let Some(bytes) = read_if_exists(&path)? {
            files.push((rel.clone(), bytes));
        }
    }
    store.replace_link_files(page_id, &files)?;
    Ok(())
}

/// After page `page_id` was loaded from disk: its files `rels` are known as
/// they are now.
///
/// # Errors
/// If the page isn't linked, a file can't be read, or on database errors.
pub fn note_files(store: &Store, page_id: &str, rels: &[String]) -> Result<(), FileError> {
    let _writing = lock(&LINK_WRITES);
    record_files(store, page_id, rels)
}

/// Write one of page `page_id`'s files next to its linked file. A file that
/// changed on disk since Mycel last read or wrote it (or that exists but was
/// never read) is left alone and reported as [`SaveOutcome::Changed`],
/// unless `force`. Writing what is already there only records it.
///
/// # Errors
/// If the page isn't linked, the path leaves the folder, or on I/O or
/// database errors.
pub fn save_file(
    store: &Store,
    page_id: &str,
    rel: &str,
    data: &[u8],
    force: bool,
) -> Result<SaveOutcome, FileError> {
    let _writing = lock(&LINK_WRITES);
    let root = linked_folder(store, page_id)?;
    let path = inside_real(&root, rel)?;
    let now = read_if_exists(&path)?;
    if now.as_deref() == Some(data) {
        store.set_link_file(page_id, rel, Some(data))?;
        return Ok(SaveOutcome::Saved);
    }
    if !force && let Some(now) = &now {
        let known = store.link_files(page_id)?.into_iter().find(|(r, _)| r == rel);
        if known.as_ref().map(|(_, disk)| disk) != Some(now) {
            return Ok(SaveOutcome::Changed);
        }
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(io(dir))?;
    }
    write_atomically(&path, data)?;
    store.set_link_file(page_id, rel, Some(data))?;
    Ok(SaveOutcome::Saved)
}

/// The paths of page `page_id`'s known files, for the watcher.
///
/// # Errors
/// If the page isn't linked or on database errors.
pub fn file_paths(store: &Store, page_id: &str) -> Result<Vec<PathBuf>, FileError> {
    let known = store.link_files(page_id)?;
    if known.is_empty() {
        return Ok(Vec::new());
    }
    let root = linked_folder(store, page_id)?;
    Ok(known.iter().filter_map(|(rel, _)| inside(&root, rel)).collect())
}

// ---- Local folders ----------------------------------------------------------

/// A Typst project found in a local folder.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderProject {
    /// The project's main `.typ` (absolute).
    pub path: String,
    /// The same, relative to the folder scanned (`/` separators).
    pub rel: String,
    /// Its folder's name for a `main.typ`, else the file's name without `.typ`.
    pub title: String,
}

/// How deep a scan looks below the folder.
const SCAN_DEPTH: usize = 6;
/// A scan stops after this many `.typ` files (a home folder is no project).
const SCAN_FILES: usize = 2_000;
/// `.typ` files larger than this aren't read for references.
const SCAN_READ_BYTES: u64 = 1024 * 1024;
/// Folders that never hold a document's sources.
const SKIPPED: &[&str] = &["node_modules", "target", "dist", "build", "__MACOSX"];

fn is_typst(path: &Path) -> bool {
    path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("typ"))
}

/// Collect `.typ` files under `dir`. A folder with a `main.typ` is one
/// project: it isn't looked into further (its subfolders are its chapters).
fn collect(dir: &Path, depth: usize, mains: &mut Vec<PathBuf>, loose: &mut Vec<PathBuf>) -> Result<(), FileError> {
    let mut entries: Vec<_> = std::fs::read_dir(dir)
        .map_err(io(dir))?
        .filter_map(Result::ok)
        .collect();
    entries.sort_by_key(std::fs::DirEntry::file_name);
    let main = dir.join("main.typ");
    if std::fs::symlink_metadata(&main).is_ok_and(|meta| meta.is_file()) {
        mains.push(main);
        return Ok(());
    }
    for entry in entries {
        if mains.len() + loose.len() >= SCAN_FILES {
            break;
        }
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with('.') || SKIPPED.contains(&name.as_ref()) {
            continue;
        }
        // Links aren't followed: they can lead anywhere, including in circles.
        let Ok(kind) = entry.file_type() else { continue };
        let path = entry.path();
        if kind.is_dir() && depth < SCAN_DEPTH {
            // An unreadable folder is skipped, not fatal.
            let _ = collect(&path, depth + 1, mains, loose);
        } else if kind.is_file() && is_typst(&path) {
            loose.push(path);
        }
    }
    Ok(())
}

/// The `.typ` files `path` refers to (`#include`, `#import`, …), resolved
/// next to it. Unreadable or large files refer to nothing.
fn referenced(path: &Path) -> Vec<PathBuf> {
    let small = std::fs::metadata(path).is_ok_and(|meta| meta.len() <= SCAN_READ_BYTES);
    let Some(source) = small.then(|| std::fs::read_to_string(path).ok()).flatten() else {
        return Vec::new();
    };
    let dir = path.parent().unwrap_or(Path::new("/"));
    string_literals(&source)
        .iter()
        .filter(|literal| !literal.starts_with('@') && is_typst(Path::new(literal.as_str())))
        .filter_map(|literal| inside(dir, literal))
        .collect()
}

/// The Typst projects in `root`: every folder holding a `main.typ` (as one
/// project), and every other `.typ` that no other `.typ` found includes or
/// imports. Hidden folders, links and build folders are skipped.
///
/// # Errors
/// If `root` can't be read.
pub fn scan_folder(root: &Path) -> Result<Vec<FolderProject>, FileError> {
    let mut mains = Vec::new();
    let mut loose = Vec::new();
    collect(root, 0, &mut mains, &mut loose)?;
    let used: HashSet<PathBuf> = loose.iter().flat_map(|path| referenced(path)).collect();
    let mut projects: Vec<FolderProject> = mains
        .iter()
        .map(|path| (path, true))
        .chain(loose.iter().filter(|path| !used.contains(*path)).map(|path| (path, false)))
        .filter_map(|(path, is_main)| {
            let rel = path.strip_prefix(root).ok()?.to_str()?.replace('\\', "/");
            let named = if is_main { path.parent().unwrap_or(root) } else { path.as_path() };
            let name = if is_main && named == root { root } else { named };
            let title = if is_main {
                name.file_name()?.to_string_lossy().into_owned()
            } else {
                name.file_stem()?.to_string_lossy().into_owned()
            };
            Some(FolderProject { path: path.to_str()?.to_owned(), rel, title })
        })
        .collect();
    projects.sort_by(|a, b| a.rel.cmp(&b.rel));
    Ok(projects)
}

/// Write a new file at `rel` under `dir` (creating folders); an existing file
/// is never replaced. Returns whether it was written.
///
/// # Errors
/// If the path leaves `dir`, or on I/O errors.
pub fn write_new_in(dir: &Path, rel: &str, data: &[u8]) -> Result<bool, FileError> {
    use std::io::Write as _;
    let path = inside_real(dir, rel)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(io(parent))?;
    }
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
        Ok(mut file) => file.write_all(data).map_err(io(&path)).map(|()| true),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
        Err(e) => Err(io(&path)(e)),
    }
}

// ---- Commands ---------------------------------------------------------------

/// Save one of a linked page's files (headers `page`, `rel`, `force` = `1`
/// to overwrite outside changes; the body is the file).
#[tauri::command]
pub async fn project_save_file(store: State<'_, StoreState>, request: Request<'_>) -> CommandResult<SaveOutcome> {
    let page_id = header(&request, "page")?;
    let rel = header(&request, "rel")?;
    let force = header(&request, "force")? == "1";
    let data = body(&request)?;
    let store = Arc::clone(&store.0);
    blocking(move || save_file(&store, &page_id, &rel, &data, force)).await
}

/// Record which of a linked page's files were just loaded from disk.
#[tauri::command]
pub async fn project_note_files(store: State<'_, StoreState>, page_id: String, rels: Vec<String>) -> CommandResult<()> {
    let store = Arc::clone(&store.0);
    blocking(move || note_files(&store, &page_id, &rels)).await
}

/// The files of a linked page that changed outside Mycel.
#[tauri::command]
pub async fn project_changed_files(store: State<'_, StoreState>, page_id: String) -> CommandResult<Vec<String>> {
    let store = Arc::clone(&store.0);
    blocking(move || {
        let _writing = lock(&LINK_WRITES);
        changed_files(&store, &page_id)
    })
    .await
}

/// Pick a folder with the native dialog; `None` when cancelled.
#[tauri::command]
pub async fn folder_pick_dialog<R: Runtime>(app: AppHandle<R>) -> CommandResult<Option<String>> {
    blocking(move || {
        let Some(picked) = app.dialog().file().blocking_pick_folder() else {
            return Ok(None);
        };
        let path = picked.into_path().map_err(|e| FileError::BadPath(e.to_string()))?;
        Ok(path.to_str().map(str::to_owned))
    })
    .await
}

/// The Typst projects in folder `path`.
#[tauri::command]
pub async fn folder_scan(path: String) -> CommandResult<Vec<FolderProject>> {
    blocking(move || scan_folder(Path::new(&path))).await
}

/// Open a project found by [`folder_scan`] (its main `.typ`), as the Open
/// dialog would. Only `.typ` files: the path comes from the UI.
#[tauri::command]
pub async fn folder_open<R: Runtime>(app: AppHandle<R>, path: String) -> CommandResult<crate::files::Opened> {
    use tauri::Manager as _;
    blocking(move || {
        let path = PathBuf::from(path);
        if !is_typst(&path) {
            return Err(FileError::BadPath(path.display().to_string()));
        }
        let opened = app.state::<crate::files::FilesState>().open(&path)?;
        crate::recent::record(&app, Path::new(&opened.path));
        Ok(opened)
    })
    .await
}

/// Write a new file under a folder (headers `dir`, `rel`; the body is the
/// file); never replaces one. Exporting a page to a folder.
#[tauri::command]
pub async fn folder_write_new(request: Request<'_>) -> CommandResult<bool> {
    let dir = header(&request, "dir")?;
    let rel = header(&request, "rel")?;
    let data = body(&request)?;
    blocking(move || write_new_in(Path::new(&dir), &rel, &data)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Link;

    /// A fresh folder under the system's temp directory.
    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mycel-project-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    /// A store with page `p` linked to `dir/main.typ`.
    fn linked(dir: &Path) -> Store {
        let store = Store::in_memory().unwrap();
        let path = dir.join("main.typ");
        write(&path, "= Main");
        store
            .set_link("p", &Link { path: path.to_str().unwrap().to_owned(), disk: Some(b"= Main".to_vec()), saved: "= Main".to_owned() })
            .unwrap();
        store
    }

    #[test]
    fn save_file_should_write_a_new_file_and_remember_it() {
        let dir = folder("save-new");
        let store = linked(&dir);
        let outcome = save_file(&store, "p", "chapters/intro.typ", b"Intro", false).unwrap();
        assert_eq!(outcome, SaveOutcome::Saved);
        assert_eq!(std::fs::read(dir.join("chapters/intro.typ")).unwrap(), b"Intro");
        assert_eq!(changed_files(&store, "p").unwrap(), [] as [std::string::String; 0]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn save_file_should_refuse_a_file_changed_outside_unless_forced() {
        let dir = folder("save-changed");
        let store = linked(&dir);
        save_file(&store, "p", "refs.bib", b"one", false).unwrap();
        write(&dir.join("refs.bib"), "edited elsewhere");
        assert_eq!(changed_files(&store, "p").unwrap(), vec!["refs.bib".to_owned()]);
        assert_eq!(save_file(&store, "p", "refs.bib", b"two", false).unwrap(), SaveOutcome::Changed);
        assert_eq!(std::fs::read(dir.join("refs.bib")).unwrap(), b"edited elsewhere");
        assert_eq!(save_file(&store, "p", "refs.bib", b"two", true).unwrap(), SaveOutcome::Saved);
        assert_eq!(std::fs::read(dir.join("refs.bib")).unwrap(), b"two");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn save_file_should_not_overwrite_a_file_mycel_never_read() {
        let dir = folder("save-unknown");
        let store = linked(&dir);
        write(&dir.join("notes.txt"), "mine");
        assert_eq!(save_file(&store, "p", "notes.txt", b"other", false).unwrap(), SaveOutcome::Changed);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn save_file_should_refuse_paths_that_leave_the_folder() {
        let dir = folder("save-out");
        let store = linked(&dir);
        assert!(matches!(save_file(&store, "p", "../evil.typ", b"x", true), Err(FileError::BadPath(_))));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn save_file_should_refuse_a_folder_linking_outside() {
        let dir = folder("save-link");
        let outside = folder("save-link-target");
        let store = linked(&dir);
        std::os::unix::fs::symlink(&outside, dir.join("out")).unwrap();
        assert!(matches!(save_file(&store, "p", "out/x.typ", b"x", true), Err(FileError::BadPath(_))));
        assert!(!outside.join("x.typ").exists());
        std::fs::remove_dir_all(&dir).unwrap();
        std::fs::remove_dir_all(&outside).unwrap();
    }

    #[test]
    fn note_files_should_make_the_disk_contents_known() {
        let dir = folder("note");
        let store = linked(&dir);
        write(&dir.join("ch1.typ"), "Chapter");
        note_files(&store, "p", &["ch1.typ".to_owned(), "missing.typ".to_owned()]).unwrap();
        assert_eq!(store.link_files("p").unwrap(), vec![("ch1.typ".to_owned(), b"Chapter".to_vec())]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn changed_files_should_list_a_deleted_file() {
        let dir = folder("deleted");
        let store = linked(&dir);
        save_file(&store, "p", "ch1.typ", b"x", false).unwrap();
        std::fs::remove_file(dir.join("ch1.typ")).unwrap();
        assert_eq!(changed_files(&store, "p").unwrap(), vec!["ch1.typ".to_owned()]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn know_current_files_should_accept_outside_changes_and_forget_deleted_files() {
        let dir = folder("know");
        let store = linked(&dir);
        save_file(&store, "p", "a.typ", b"a", false).unwrap();
        save_file(&store, "p", "b.typ", b"b", false).unwrap();
        write(&dir.join("a.typ"), "edited");
        std::fs::remove_file(dir.join("b.typ")).unwrap();
        know_current_files(&store, "p").unwrap();
        assert_eq!(store.link_files("p").unwrap(), vec![("a.typ".to_owned(), b"edited".to_vec())]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn scan_folder_should_find_main_folders_and_loose_documents() {
        let dir = folder("scan");
        write(&dir.join("thesis/main.typ"), "#include \"chapters/a.typ\"");
        write(&dir.join("thesis/chapters/a.typ"), "A");
        write(&dir.join("thesis/chapters/notes.typ"), "unused but inside a project");
        write(&dir.join("notes/todo.typ"), "= Todo");
        write(&dir.join("report.typ"), "#import \"lib/style.typ\": *\n#include \"part.typ\"");
        write(&dir.join("part.typ"), "Part");
        write(&dir.join("lib/style.typ"), "#let x = 1");
        write(&dir.join(".hidden/secret.typ"), "no");
        write(&dir.join("node_modules/pkg/x.typ"), "no");
        let found: Vec<(String, String)> =
            scan_folder(&dir).unwrap().into_iter().map(|p| (p.rel, p.title)).collect();
        assert_eq!(
            found,
            vec![
                ("notes/todo.typ".to_owned(), "todo".to_owned()),
                ("report.typ".to_owned(), "report".to_owned()),
                ("thesis/main.typ".to_owned(), "thesis".to_owned()),
            ]
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn scan_folder_should_name_a_main_at_the_root_after_the_folder() {
        let dir = folder("scan-root");
        write(&dir.join("main.typ"), "= Doc");
        let found = scan_folder(&dir).unwrap();
        let expected = dir.file_name().unwrap().to_string_lossy().into_owned();
        assert_eq!(found.iter().map(|p| p.title.clone()).collect::<Vec<_>>(), vec![expected]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn write_new_in_should_never_replace_a_file() {
        let dir = folder("write-new");
        assert!(write_new_in(&dir, "Doc/main.typ", b"one").unwrap());
        assert!(!write_new_in(&dir, "Doc/main.typ", b"two").unwrap());
        assert_eq!(std::fs::read(dir.join("Doc/main.typ")).unwrap(), b"one");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
