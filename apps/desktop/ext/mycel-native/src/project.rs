//! Local folders of Typst projects, and a folder project's other files
//! (chapters, bibliographies, images next to its main `.typ`): the Tauri
//! app's `project.rs` and `file_read` / `file_missing`.
//!
//! The UI never names a folder of its own: a folder is read only once the
//! user picked it with the system's dialog (this run) or added it to the
//! sidebar's list, which is kept in the app's data folder (`folders.json`).
//! A project opens as its main `.typ` (`Files`' opened file); its other
//! files are read and written next to it, each remembered as Mycel last
//! read or wrote it (the `link_files` table of the page linked to the main
//! file), so a save never overwrites a file someone changed outside Mycel
//! without asking.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};

use nsh_core::file_dialog::OpenDialog;
use nsh_core::prelude::*;

use crate::files::{self, MAX_FILE_BYTES, inside, read_if_exists, string_literals, write_atomically};
use crate::links;

/// How deep a scan looks below the folder.
const SCAN_DEPTH: usize = 6;
/// A scan stops after this many `.typ` files (a home folder is no project).
const SCAN_FILES: usize = 2_000;
/// `.typ` files larger than this aren't read for references.
const SCAN_READ_BYTES: u64 = 1024 * 1024;
/// Folders that never hold a document's sources.
const SKIPPED: &[&str] = &["node_modules", "target", "dist", "build", "__MACOSX"];

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // Plain lists: a panic elsewhere can't leave them half-updated.
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Held while a project file is compared and written, so Mycel's own
/// writes are never half seen (main's `LINK_WRITES`). Never taken while
/// the workspace's lock is held.
static WRITES: Mutex<()> = Mutex::new(());

/// A Typst project found in a local folder.
#[derive(Debug, Clone, Default, PartialEq, Eq, JsObject)]
pub struct FolderProject {
    /// The project's main `.typ` (absolute).
    pub path: String,
    /// The same, relative to the folder scanned (`/` separators).
    pub rel: String,
    /// Its folder's name for a `main.typ`, else the file's name without `.typ`.
    pub title: String,
}

/// Local folders of Typst projects and a project's other files.
#[module]
pub struct Projects;

#[module]
impl Projects {
    /// Asks for a folder with the system's dialog; `null` when the user
    /// cancels. The folder may be read and written from then on, this run
    /// (`addFolder` keeps it in the sidebar's list, and readable, for good).
    pub async fn pick_folder(sys: System) -> Result<Option<String>, String> {
        locate(&sys);
        let picked = pick_paths(OpenDialog::folders())
            .await
            .map_err(|e| e.to_string())?;
        let Some(dir) = picked.and_then(|paths| paths.into_iter().next()) else {
            return Ok(None);
        };
        let dir = canonical(&dir)?;
        lock(picked_folders()).insert(dir.clone());
        Ok(Some(dir))
    }

    /// The folders in the sidebar's list, in the order added.
    pub fn folders(sys: System) -> Vec<String> {
        locate(&sys);
        load_folders()
    }

    /// Adds folder `path`, one picked with `pickFolder`, to the sidebar's
    /// list (once).
    pub fn add_folder(path: String, sys: System) -> Result<(), String> {
        locate(&sys);
        let mut folders = load_folders();
        if folders.contains(&path) {
            return Ok(());
        }
        if !lock(picked_folders()).contains(&path) {
            return Err(format!("{path} wasn't picked in Mycel"));
        }
        folders.push(path);
        save_folders(&folders)
    }

    /// Takes folder `path` off the sidebar's list; Mycel no longer reads it
    /// (the folder stays on disk).
    pub fn forget_folder(path: String, sys: System) -> Result<(), String> {
        locate(&sys);
        lock(picked_folders()).remove(&path);
        let mut folders = load_folders();
        folders.retain(|f| f != &path);
        save_folders(&folders)
    }

    /// The Typst projects in granted folder `path`: every folder holding a
    /// `main.typ` (as one project), and every other `.typ` no other `.typ`
    /// found includes or imports, and every `.mycel` file. Hidden folders,
    /// links and build folders are skipped.
    pub async fn scan(path: String, sys: System) -> Result<Vec<FolderProject>, String> {
        locate(&sys);
        let root = granted(Path::new(&path))?;
        blocking(move || scan_folder(&root))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Opens a project's main `.typ` or a `.mycel` file (from `scan`, inside
    /// a granted folder) as `Files.openDialog` would; it joins the recent list.
    pub async fn open(path: String, sys: System) -> Result<files::Opened, String> {
        locate(&sys);
        files::locate_recent(&sys);
        let file = granted(Path::new(&path))?;
        if !files::is_document(&file) {
            return Err(format!("{path} isn't a .typ or .mycel file"));
        }
        blocking(move || files::open(&file))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Writes a new file at `rel` under granted folder `dir` (making the
    /// folders it needs) unless one is there: exporting a page to a folder.
    /// Resolves whether it wrote.
    pub async fn write_new(dir: String, rel: String, data: Vec<u8>, sys: System) -> Result<bool, String> {
        locate(&sys);
        let root = granted(Path::new(&dir))?;
        blocking(move || write_new_in(&root, &rel, &data))
            .await
            .map_err(|e| e.to_string())?
    }

    /// File `rel` next to opened main file `path`; an error when it is
    /// outside that folder, missing or over 25 MB.
    pub async fn read(path: String, rel: String) -> Result<Vec<u8>, String> {
        files::known(&path)?;
        blocking(move || {
            let file = inside_real(&folder_of(&path)?, &rel)?;
            let size = std::fs::metadata(&file).map_err(|e| format!("{rel}: {e}"))?.len();
            if size > MAX_FILE_BYTES {
                return Err(format!("{rel} is too large ({} MB)", size / 1_000_000));
            }
            std::fs::read(&file).map_err(|e| format!("{rel}: {e}"))
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Writes file `rel` next to opened main file `path` (its page's file):
    /// `"saved"`, or `"changed"` when it changed on disk since Mycel last
    /// read or wrote it, or exists and was never read, and nothing was
    /// written (`force` overwrites it). Writing what is there only notes it.
    pub async fn save_file(
        path: String,
        rel: String,
        data: Vec<u8>,
        force: bool,
        sys: System,
    ) -> Result<String, String> {
        let workspace = crate::workspace::handle(&sys)?;
        files::known(&path)?;
        blocking(move || save_file_in(&workspace, &path, &rel, &data, force))
            .await
            .map_err(|e| e.to_string())?
    }

    /// After loading opened main file `path`'s page: its files `rels` are
    /// known as they are on disk now (Mycel notes them itself when it links
    /// the page; this is for files the page took since).
    pub async fn note_files(path: String, rels: Vec<String>, sys: System) -> Result<(), String> {
        let workspace = crate::workspace::handle(&sys)?;
        files::known(&path)?;
        blocking(move || {
            let _writing = lock(&WRITES);
            let root = folder_of(&path)?;
            let mut known = Vec::new();
            for rel in rels {
                let Ok(file) = inside_real(&root, &rel) else {
                    continue;
                };
                if let Some(bytes) = read_if_exists(&file)? {
                    known.push((rel, bytes));
                }
            }
            crate::workspace::with_linked(&workspace, &path, |store, id| {
                links::replace_link_files(store, id, &known)
            })
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// The files of opened main file `path`'s project that differ on disk
    /// from what Mycel last read or wrote, or are gone.
    pub async fn changed_files(path: String, sys: System) -> Result<Vec<String>, String> {
        let workspace = crate::workspace::handle(&sys)?;
        files::known(&path)?;
        blocking(move || {
            let _writing = lock(&WRITES);
            let known = crate::workspace::with_linked(&workspace, &path, links::link_files)?;
            changed(&folder_of(&path)?, &known)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Which of `rels` aren't next to opened main file `path` (or would be
    /// outside its folder).
    pub async fn missing(path: String, rels: Vec<String>) -> Result<Vec<String>, String> {
        files::known(&path)?;
        blocking(move || {
            let root = folder_of(&path)?;
            Ok(rels
                .into_iter()
                .filter(|rel| inside(&root, rel).is_none_or(|file| !file.is_file()))
                .collect())
        })
        .await
        .map_err(|e| e.to_string())?
    }
}

/// Whether `path` (absolute, canonical) lies in a folder the user picked
/// this run or added to the sidebar: Mycel may read it.
pub(crate) fn is_granted(path: &Path) -> bool {
    let folders = load_folders();
    let picked = lock(picked_folders());
    folders
        .iter()
        .chain(picked.iter())
        .any(|dir| path.starts_with(Path::new(dir)))
}

/// `path` made canonical, when it lies in a granted folder.
fn granted(path: &Path) -> Result<PathBuf, String> {
    let real = std::fs::canonicalize(path).map_err(|e| format!("{}: {e}", path.display()))?;
    if is_granted(&real) {
        Ok(real)
    } else {
        Err(format!("{} isn't in a folder added to Mycel", path.display()))
    }
}

fn canonical(path: &Path) -> Result<String, String> {
    let real = std::fs::canonicalize(path).map_err(|e| format!("{}: {e}", path.display()))?;
    real.to_str()
        .map(str::to_owned)
        .ok_or_else(|| format!("{} isn't a UTF-8 path", real.display()))
}

/// The folder holding opened file `path`.
fn folder_of(path: &str) -> Result<PathBuf, String> {
    Path::new(path)
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| format!("{path} has no folder"))
}

/// `rel` inside `root`, refusing paths that climb out, folders that exist
/// already but lead out of `root` through a link, and a link in the file's
/// own place (main's `inside_real`).
fn inside_real(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let bad = || format!("{rel} is outside the project's folder");
    let path = inside(root, rel).ok_or_else(bad)?;
    let real_root = std::fs::canonicalize(root).map_err(|e| format!("{}: {e}", root.display()))?;
    // The deepest folder that exists already decides where the file lands.
    let mut dir = path.parent();
    while let Some(d) = dir {
        if d.exists() {
            break;
        }
        dir = d.parent();
    }
    if let Some(d) = dir {
        let resolved = std::fs::canonicalize(d).map_err(|e| format!("{}: {e}", d.display()))?;
        if !resolved.starts_with(&real_root) {
            return Err(bad());
        }
    }
    if std::fs::symlink_metadata(&path).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return Err(bad());
    }
    Ok(path)
}

/// The files of `known` (relative to `root`, as Mycel last read or wrote
/// them) that differ on disk now or are gone.
fn changed(root: &Path, known: &[(String, Vec<u8>)]) -> Result<Vec<String>, String> {
    let mut changed = Vec::new();
    for (rel, disk) in known {
        let Some(file) = inside(root, rel) else { continue };
        if read_if_exists(&file)?.as_deref() != Some(disk.as_slice()) {
            changed.push(rel.clone());
        }
    }
    Ok(changed)
}

/// [`Projects::save_file`] on open workspace `workspace`.
pub(crate) fn save_file_in(
    workspace: &crate::workspace::Handle,
    path: &str,
    rel: &str,
    data: &[u8],
    force: bool,
) -> Result<String, String> {
    let _writing = lock(&WRITES);
    let known = crate::workspace::with_linked(workspace, path, links::link_files)?;
    let file = inside_real(&folder_of(path)?, rel)?;
    let now = read_if_exists(&file)?;
    if now.as_deref() != Some(data) {
        if !force && let Some(now) = &now {
            let was = known.iter().find(|(r, _)| r == rel).map(|(_, disk)| disk);
            if was != Some(now) {
                return Ok("changed".to_owned());
            }
        }
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        }
        write_atomically(&file, data)?;
    }
    crate::workspace::with_linked(workspace, path, |store, id| links::set_link_file(store, id, rel, data))?;
    Ok("saved".to_owned())
}

/// Writes a new file at `rel` under `dir` (making folders); an existing
/// file is never replaced. Returns whether it was written.
fn write_new_in(dir: &Path, rel: &str, data: &[u8]) -> Result<bool, String> {
    use std::io::Write as _;
    let path = inside_real(dir, rel)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
    }
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
        Ok(mut file) => file
            .write_all(data)
            .and_then(|()| file.sync_all())
            .map(|()| true)
            .map_err(|e| format!("{}: {e}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

fn is_typst(path: &Path) -> bool {
    path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("typ"))
}

/// Collects the `.typ` and `.mycel` files under `dir` (a `.mycel` file holds
/// its own sources, so nothing includes it). A folder with a `main.typ` is one
/// project: it isn't looked into further (its subfolders are its chapters).
fn collect(dir: &Path, depth: usize, mains: &mut Vec<PathBuf>, loose: &mut Vec<PathBuf>) -> Result<(), String> {
    let mut entries: Vec<_> = std::fs::read_dir(dir)
        .map_err(|e| format!("{}: {e}", dir.display()))?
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
        // Links aren't followed: they can lead anywhere, in circles too.
        let Ok(kind) = entry.file_type() else { continue };
        let path = entry.path();
        if kind.is_dir() && depth < SCAN_DEPTH {
            // An unreadable folder is skipped, not fatal.
            let _ = collect(&path, depth + 1, mains, loose);
        } else if kind.is_file() && files::is_document(&path) {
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

/// The Typst projects in `root` (main's `scan_folder`).
fn scan_folder(root: &Path) -> Result<Vec<FolderProject>, String> {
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
            let title = if is_main {
                path.parent().unwrap_or(root).file_name()?.to_string_lossy().into_owned()
            } else {
                path.file_stem()?.to_string_lossy().into_owned()
            };
            Some(FolderProject {
                path: path.to_str()?.to_owned(),
                rel,
                title,
            })
        })
        .collect();
    projects.sort_by(|a, b| a.rel.cmp(&b.rel));
    Ok(projects)
}

static FOLDERS_FILE: OnceLock<Option<PathBuf>> = OnceLock::new();

/// Finds where the sidebar's folders are kept: the app's data folder, which
/// only a call from JS knows (its `System`).
pub(crate) fn locate(sys: &System) {
    FOLDERS_FILE.get_or_init(|| sys.data_dir.as_ref().map(|dir| dir.join("folders.json")));
}

/// The folders picked this run.
fn picked_folders() -> &'static Mutex<HashSet<String>> {
    static PICKED: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    PICKED.get_or_init(Default::default)
}

/// The list where there is no data folder (or before [`locate`], as in
/// unit tests).
fn memory_folders() -> &'static Mutex<Vec<String>> {
    static FOLDERS: OnceLock<Mutex<Vec<String>>> = OnceLock::new();
    FOLDERS.get_or_init(Default::default)
}

/// The sidebar's folders. An unreadable list counts as empty: the folders
/// can be added again.
fn load_folders() -> Vec<String> {
    match FOLDERS_FILE.get().cloned().flatten() {
        Some(file) => std::fs::read(file)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default(),
        None => lock(memory_folders()).clone(),
    }
}

fn save_folders(list: &[String]) -> Result<(), String> {
    match FOLDERS_FILE.get().cloned().flatten() {
        Some(file) => {
            if let Some(dir) = file.parent() {
                std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
            }
            let json = serde_json::to_vec(list).map_err(|e| e.to_string())?;
            write_atomically(&file, &json)
        }
        None => {
            *lock(memory_folders()) = list.to_vec();
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh folder under the system's temp directory.
    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mycel-nsh-project-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::canonicalize(dir).unwrap()
    }

    fn write(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    #[test]
    fn scan_should_find_main_projects_and_loose_files_not_included_elsewhere() {
        let dir = folder("scan");
        write(&dir.join("thesis/main.typ"), "#include \"ch1.typ\"");
        write(&dir.join("thesis/ch1.typ"), "= One");
        write(&dir.join("notes/a.typ"), "#include \"b.typ\"");
        write(&dir.join("notes/b.typ"), "= B");
        write(&dir.join(".hidden/x.typ"), "= X");
        write(&dir.join("node_modules/y.typ"), "= Y");
        write(&dir.join("Lab Task.mycel"), "zip");
        let found: Vec<(String, String)> = scan_folder(&dir)
            .unwrap()
            .into_iter()
            .map(|p| (p.rel, p.title))
            .collect();
        assert_eq!(
            found,
            [
                ("Lab Task.mycel".to_owned(), "Lab Task".to_owned()),
                ("notes/a.typ".to_owned(), "a".to_owned()),
                ("thesis/main.typ".to_owned(), "thesis".to_owned()),
            ]
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_folder_should_be_granted_only_once_picked_or_listed() {
        let dir = folder("grant");
        let file = dir.join("main.typ");
        write(&file, "= Hi");
        assert!(granted(&file).is_err());
        lock(picked_folders()).insert(dir.to_str().unwrap().to_owned());
        assert_eq!(granted(&file).unwrap(), file);
        lock(picked_folders()).remove(dir.to_str().unwrap());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn write_new_should_never_replace_a_file_or_leave_the_folder() {
        let dir = folder("write-new");
        assert!(write_new_in(&dir, "paper/main.typ", b"one").unwrap());
        assert!(!write_new_in(&dir, "paper/main.typ", b"two").unwrap());
        assert_eq!(std::fs::read(dir.join("paper/main.typ")).unwrap(), b"one");
        assert!(write_new_in(&dir, "../escape.typ", b"x").is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn inside_real_should_refuse_a_link_leading_out_of_the_folder() {
        let dir = folder("link-out");
        let outside = folder("link-target");
        std::os::unix::fs::symlink(&outside, dir.join("out")).unwrap();
        assert!(inside_real(&dir, "out/x.typ").is_err());
        assert!(inside_real(&dir, "in/x.typ").is_ok());
        std::fs::remove_dir_all(&dir).unwrap();
        std::fs::remove_dir_all(&outside).unwrap();
    }

    #[test]
    fn changed_should_list_files_edited_or_deleted_outside() {
        let dir = folder("changed");
        write(&dir.join("a.bib"), "same");
        write(&dir.join("b.bib"), "edited");
        let known = [
            ("a.bib".to_owned(), b"same".to_vec()),
            ("b.bib".to_owned(), b"before".to_vec()),
            ("gone.png".to_owned(), b"png".to_vec()),
        ];
        assert_eq!(changed(&dir, &known).unwrap(), ["b.bib", "gone.png"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
