//! Documents on disk, as `.typ` or `.mycel` files: opening one, the files it
//! refers to, saving it back, the recent list and watching for changes from
//! other programs. The Tauri app's `files.rs`, `recent.rs` and `watch.rs`,
//! without its page store: here a document is the file it was opened from.
//!
//! A `.typ` file's files are the ones in its folder it refers to; a
//! `.mycel` file carries its own (`bundle`), kept in memory while it is
//! open and written back with every save, with the packages the page uses
//! and a thumbnail of its first page.
//!
//! The UI never names a path of its own. Paths come from a native dialog or
//! the recent list, and Rust remembers them: an opened file may be saved and
//! have the files it refers to read, nothing else. One exception: the files
//! and folders dropped on the app for an import (`Files::read_dropped`) are
//! paths the UI names, read for a copy and not remembered.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{Read as _, Write as _};
use std::path::{Component, Path, PathBuf};
use std::rc::Rc;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::Duration;

use nsh_core::file_dialog::{FileFilter, OpenDialog, SaveDialog};
use nsh_core::prelude::*;
use typst_syntax::{SyntaxKind, SyntaxNode, ast};

use crate::bundle::{self, File};

/// Files bigger than this aren't taken along with a document.
pub(crate) const MAX_FILE_BYTES: u64 = 25 * 1024 * 1024;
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

/// What an opened `.mycel` file carries besides its page.
#[derive(Clone)]
struct Carried {
    /// The title its manifest gives, written back on save.
    title: String,
    /// Its files, bundled packages included; shared, as they can be large.
    files: Arc<Vec<File>>,
}

/// The opened `.mycel` files' contents, by absolute path.
fn carried() -> &'static Mutex<HashMap<String, Carried>> {
    static CARRIED: OnceLock<Mutex<HashMap<String, Carried>>> = OnceLock::new();
    CARRIED.get_or_init(Default::default)
}

/// Whether `path` names a `.mycel` file (else a `.typ` one).
pub(crate) fn is_mycel(path: &Path) -> bool {
    path.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("mycel"))
}

/// The page's files the folder of `.typ` file `path` holds that `source`
/// refers to, read now.
fn disk_files(path: &Path, source: &str) -> Vec<File> {
    let Some(root) = path.parent() else {
        return Vec::new();
    };
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    referenced_files(root, &name, source)
        .into_iter()
        // Read as the list was made: a file may have gone since.
        .filter_map(|rel| {
            let bytes = std::fs::read(inside(root, &rel)?).ok()?;
            Some((rel, bytes))
        })
        .collect()
}

/// Whether `path` names a `.typ` or `.mycel` file, by its extension.
fn is_document(path: &Path) -> bool {
    path.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("typ") || e.eq_ignore_ascii_case("mycel"))
}

/// What opened `.mycel` file `path` carries; after a restart (a linked
/// page's file, known but not opened this run) unpacked from the bytes Mycel
/// last read or wrote there. `None` for a `.typ` file, or a `.mycel` one
/// never written yet.
fn carried_of(path: &str) -> Result<Option<Carried>, String> {
    if let Some(carried) = lock(carried()).get(path) {
        return Ok(Some(carried.clone()));
    }
    if !is_mycel(Path::new(path)) {
        return Ok(None);
    }
    let Some(bytes) = known(path)? else {
        return Ok(None);
    };
    let bundle = bundle::unpack(path, &bytes)?;
    let unpacked = Carried {
        title: bundle.title,
        files: Arc::new(bundle.files),
    };
    lock(carried()).insert(path.to_owned(), unpacked.clone());
    Ok(Some(unpacked))
}

/// The packages opened `.mycel` file `path` carries, as its files under
/// `packages/` (`mycel-world` reads them from there before any other
/// source, so the page compiles offline as it was written); none for a
/// `.typ` file.
pub(crate) fn carried_packages(path: &str) -> Result<Vec<File>, String> {
    let packages = format!("{}/", mycel_world::BUNDLED_PACKAGES);
    Ok(carried_of(path)?
        .map(|carried| {
            carried
                .files
                .iter()
                .filter(|(rel, _)| rel.starts_with(&packages))
                .cloned()
                .collect()
        })
        .unwrap_or_default())
}

/// The files of the document opened at `path`: what a `.mycel` file
/// carries, or what a `.typ` file's folder holds that `source` refers to.
fn files_of(path: &str, source: &str) -> Result<Arc<Vec<File>>, String> {
    Ok(match carried_of(path)? {
        Some(carried) => carried.files,
        None => Arc::new(disk_files(Path::new(path), source)),
    })
}

/// A document as it goes into a workspace page.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Contents {
    /// A `.mycel` file's own title, else the file name without its extension.
    pub title: String,
    /// The page's Typst source.
    pub source: String,
    /// The page's files, bundled packages left out (the engine fetches them).
    pub files: Vec<File>,
}

/// The document Mycel last read or wrote at opened file `path`: its page,
/// its title and its files (what a `.mycel` file carries, or what a `.typ`
/// file's folder holds that it refers to, read now).
pub(crate) fn contents(path: &str) -> Result<Contents, String> {
    let Some(bytes) = known(path)? else {
        return Err(format!("{path} hasn't been written yet"));
    };
    let file = Path::new(path);
    if is_mycel(file) {
        let bundle = bundle::unpack(path, &bytes)?;
        let packages = format!("{}/", mycel_world::BUNDLED_PACKAGES);
        let files = bundle
            .files
            .iter()
            .filter(|(rel, _)| !rel.starts_with(&packages))
            .cloned()
            .collect();
        lock(carried()).insert(
            path.to_owned(),
            Carried {
                title: bundle.title.clone(),
                files: Arc::new(bundle.files),
            },
        );
        return Ok(Contents {
            title: bundle.title,
            source: bundle.source,
            files,
        });
    }
    let source =
        String::from_utf8(bytes).map_err(|_| format!("{path} is not a UTF-8 text file"))?;
    Ok(Contents {
        title: file
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default(),
        files: disk_files(file, &source),
        source,
    })
}

/// Reads opened file `path` again: what Mycel knows it by becomes what is
/// on disk now (a `.mycel` file's contents are unpacked again when asked).
pub(crate) fn reread(path: &str) -> Result<(), String> {
    known(path)?;
    let _writing = lock(&WRITES);
    let bytes = std::fs::read(path).map_err(|e| format!("{path}: {e}"))?;
    lock(carried()).remove(path);
    lock(opened()).insert(path.to_owned(), Some(bytes));
    Ok(())
}

/// Makes `path` an opened file Mycel last read or wrote as `disk`, unless it
/// is one already: a linked page's file after a restart.
pub(crate) fn seed_known(path: &str, disk: Option<Vec<u8>>) {
    lock(opened()).entry(path.to_owned()).or_insert(disk);
}

/// Sets what Mycel last read or wrote at opened file `path` to `disk`: a
/// linked page whose file changed while it had unsaved changes keeps the
/// bytes it knew, so a save refuses until forced.
pub(crate) fn set_known(path: &str, disk: Option<Vec<u8>>) {
    let _writing = lock(&WRITES);
    lock(opened()).insert(path.to_owned(), disk);
}

/// Gives engine `engine_id` (`engine`) `files`, each at `/` + its path, as
/// Typst resolves them from the page (`/doc.typ`); what it was given before
/// and isn't now goes. Returns the paths given.
pub(crate) fn give(
    engine_id: u32,
    engine: &crate::Shared,
    files: &[File],
) -> Result<Vec<String>, String> {
    let mut engine = lock(engine);
    let mut given = Vec::new();
    for (rel, bytes) in files {
        engine
            .world
            .set_file(&format!("/{rel}"), bytes.clone())
            .map_err(|e| e.to_string())?;
        given.push(rel.clone());
    }
    let now: HashSet<String> = given.iter().cloned().collect();
    let before = lock(loaded())
        .insert(engine_id, now.clone())
        .unwrap_or_default();
    for gone in before.difference(&now) {
        engine
            .world
            .remove_file(&format!("/{gone}"))
            .map_err(|e| e.to_string())?;
    }
    Ok(given)
}

/// Forgets what [`give`] gave engine `engine_id` (it closed).
pub(crate) fn forget_engine(engine_id: u32) {
    lock(loaded()).remove(&engine_id);
}

/// Gives engine `engine_id` one more file (`rel`, at `/` + `rel`), or
/// replaces it, as [`give`] would.
pub(crate) fn give_one(engine_id: u32, rel: &str, bytes: Vec<u8>) -> Result<(), String> {
    let engine = crate::engine(engine_id);
    lock(&engine)
        .world
        .set_file(&format!("/{rel}"), bytes)
        .map_err(|e| e.to_string())?;
    lock(loaded())
        .entry(engine_id)
        .or_default()
        .insert(rel.to_owned());
    Ok(())
}

/// Takes file `rel` away from engine `engine_id`.
pub(crate) fn take_one(engine_id: u32, rel: &str) -> Result<(), String> {
    let engine = crate::engine(engine_id);
    lock(&engine)
        .world
        .remove_file(&format!("/{rel}"))
        .map_err(|e| e.to_string())?;
    if let Some(given) = lock(loaded()).get_mut(&engine_id) {
        given.remove(rel);
    }
    Ok(())
}

/// Page `source` titled `title`, with `files`, as a `.mycel` file: the
/// packages engine `engine_id`'s last compile used go along, and its first
/// page as the thumbnail.
fn pack(engine_id: u32, title: &str, source: &str, files: &[File]) -> Result<Vec<u8>, String> {
    let engine = crate::engine(engine_id);
    let engine = lock(&engine);
    let packages: Vec<bundle::Package> = engine
        .used_packages()
        .iter()
        .map(|spec| bundle::Package {
            spec: spec.clone(),
            // None: not downloaded but bundled already, among `files`.
            files: engine
                .world
                .package_paths(spec)
                .unwrap_or_default()
                .into_iter()
                .filter_map(|path| {
                    let bytes = engine.world.package_bytes(spec, &path)?.to_vec();
                    Some((path.trim_start_matches('/').to_owned(), bytes))
                })
                .collect(),
        })
        .collect();
    // The thumbnail is a convenience: a page that won't draw leaves it out.
    let thumbnail = engine
        .document()
        .and_then(|document| document.pages().first())
        .and_then(|page| crate::pages::png(page, bundle::THUMBNAIL_WIDTH).ok());
    bundle::pack(title, source, files, &packages, thumbnail.as_deref())
}

/// Held while an opened file is written and its known bytes updated (and
/// while it is compared), so Mycel's own saves never look like outside
/// changes.
static WRITES: Mutex<()> = Mutex::new(());

/// An opened document.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Opened {
    /// Its absolute path: what the other calls take.
    pub path: String,
    /// Its title: a `.mycel` file's own, else the file name without its
    /// extension.
    pub title: String,
    /// The page's text.
    pub source: String,
    /// The page's files (`image("photo.png")`, `#include "ch1.typ"`): the
    /// ones a `.mycel` file carries, or the ones in a `.typ` file's folder
    /// it refers to; relative to that folder. Bundled packages aren't listed.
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

/// A file of a document: a page's image, chapter or bibliography.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct DocumentFile {
    /// Relative to the document (`media/image1.png`).
    pub path: String,
    pub data: Vec<u8>,
}

/// A file dropped on the app, or found in a dropped folder.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct DroppedFile {
    /// Its name, or its path from the dropped folder's name on
    /// (`thesis/img/a.png`), `/` between parts.
    pub path: String,
    pub data: Vec<u8>,
}

/// What a dropped folder's walk leaves out, at any depth.
const DROP_SKIPPED: [&str; 4] = [".git", "node_modules", "__MACOSX", ".DS_Store"];

/// The most a drop reads in all (the TS `MAX_IMPORT_BYTES`).
const MAX_DROP_BYTES: u64 = 200 * 1024 * 1024;

/// [`Files::read_dropped`]: `paths`' files, folders walked.
fn read_dropped_paths(paths: &[String]) -> Result<Vec<DroppedFile>, String> {
    let mut dropped = Dropped::default();
    for path in paths {
        let root = Path::new(path);
        if !root.is_absolute() {
            return Err(format!("“{path}” isn't a full path, so it can't be imported."));
        }
        let Some(name) = root.file_name().map(|n| n.to_string_lossy().into_owned()) else {
            return Err(format!("“{path}” can't be imported."));
        };
        // Followed when it is a link: the user named it (links inside a folder aren't).
        let meta = std::fs::metadata(root).map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => format!("{name} doesn't exist any more."),
            _ => format!("Couldn't read {name}: {e}"),
        })?;
        if DROP_SKIPPED.contains(&name.as_str()) {
            continue;
        }
        if meta.is_dir() {
            dropped.walk(root, &name);
        } else if meta.is_file() {
            let data = dropped.read(root, meta.len()).map_err(|e| format!("Couldn't read {name}: {e}"))?;
            if let Some(data) = data {
                dropped.found.push(DroppedFile { path: name, data });
            }
        }
        if dropped.full {
            break;
        }
    }
    Ok(dropped.found)
}

/// The files read so far for one [`Files::read_dropped`].
#[derive(Default)]
struct Dropped {
    found: Vec<DroppedFile>,
    total: u64,
    /// A file didn't fit in [`MAX_DROP_BYTES`]: nothing more is added.
    full: bool,
}

impl Dropped {
    /// Adds the files of folder `dir`, shown as `shown`, in name order.
    /// A folder or file inside it that can't be read is left out.
    fn walk(&mut self, dir: &Path, shown: &str) {
        let Ok(listing) = std::fs::read_dir(dir) else {
            return;
        };
        let mut entries: Vec<std::fs::DirEntry> = listing.flatten().collect();
        entries.sort_by_key(std::fs::DirEntry::file_name);
        for entry in entries {
            if self.full {
                return;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            // `file_type` doesn't follow links: a link is neither a file nor a folder here.
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if DROP_SKIPPED.contains(&name.as_str()) || kind.is_symlink() {
                continue;
            }
            let path = format!("{shown}/{name}");
            if kind.is_dir() {
                self.walk(&entry.path(), &path);
            } else if kind.is_file() {
                let size = entry.metadata().map_or(u64::MAX, |m| m.len());
                if let Ok(Some(data)) = self.read(&entry.path(), size) {
                    self.found.push(DroppedFile { path, data });
                }
            }
        }
    }

    /// File `file`'s bytes, its size `size` on disk, counted in the total;
    /// `None` when it is over [`MAX_FILE_BYTES`] or doesn't fit in
    /// [`MAX_DROP_BYTES`] any more (then the drop is full).
    fn read(&mut self, file: &Path, size: u64) -> std::io::Result<Option<Vec<u8>>> {
        if size > MAX_FILE_BYTES {
            return Ok(None);
        }
        if self.total.saturating_add(size) > MAX_DROP_BYTES {
            self.full = true;
            return Ok(None);
        }
        let mut data = Vec::new();
        // A file that grew since `size` was taken is still held to the limit.
        std::fs::File::open(file)?.take(MAX_FILE_BYTES + 1).read_to_end(&mut data)?;
        if data.len() as u64 > MAX_FILE_BYTES {
            return Ok(None);
        }
        self.total += data.len() as u64;
        Ok(Some(data))
    }
}

/// A document converted from another format (`.docx`, Markdown) or read
/// for an import, ready to become a page.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct ConvertedDocument {
    /// The page's Typst source.
    pub source: String,
    /// The document's own title (`.docx` properties, Markdown front matter,
    /// a `.mycel` file's), else the file's name for an imported file.
    pub title: Option<String>,
    /// The files the page takes along: those the document carries (a
    /// `.docx`'s images) and those next to it that it refers to.
    pub files: Vec<DocumentFile>,
    /// Files next to the document that it refers to, relative to it,
    /// whether or not they were found.
    pub references: Vec<String>,
    /// What wasn't converted, for the user (`2 footnotes left out`).
    pub notes: Vec<String>,
}

/// The formats an import reads.
const IMPORT_EXTENSIONS: [&str; 5] = ["docx", "md", "markdown", "typ", "mycel"];

/// Converts `.docx` or Markdown `data` (named `name`) with `mycel-convert`;
/// `present` are the files next to it there are (`None`: keep every image).
fn convert_bytes(name: &str, data: &[u8], present: Option<&[String]>) -> Result<ConvertedDocument, String> {
    let format = mycel_convert::Format::from_name(name).ok_or_else(|| format!("{name} isn't a .docx or Markdown file"))?;
    let converted = mycel_convert::convert(format, data, mycel_convert::Options { present }).map_err(|e| e.to_string())?;
    let source = mycel_doc_model::to_typst(&converted.doc)
        .map_err(|e| e.to_string())?
        .source;
    Ok(ConvertedDocument {
        source,
        title: converted.title,
        files: converted
            .files
            .into_iter()
            .map(|file| DocumentFile {
                path: file.path,
                data: file.data,
            })
            .collect(),
        references: converted.references,
        notes: converted.notes,
    })
}

/// The files of `rels` next to `path` (inside its folder, regular, at most
/// [`MAX_FILE_BYTES`]); the others are left out.
fn read_beside(path: &Path, rels: &[String]) -> Vec<DocumentFile> {
    let Some(root) = path.parent().and_then(|dir| dunce::canonicalize(dir).ok()) else {
        return Vec::new();
    };
    rels.iter()
        .filter_map(|rel| {
            let resolved = dunce::canonicalize(inside(&root, rel)?).ok()?;
            // Links are followed only when they lead to a file in the folder.
            relative(&root, &resolved)?;
            let meta = std::fs::metadata(&resolved).ok()?;
            if !meta.is_file() || meta.len() > MAX_FILE_BYTES {
                return None;
            }
            Some(DocumentFile {
                path: rel.clone(),
                data: std::fs::read(&resolved).ok()?,
            })
        })
        .collect()
}

/// File `path` read for an import: a `.typ` as it is with the files next to
/// it that it refers to, a `.mycel` file unpacked, a `.docx` or Markdown
/// file converted with the files next to it that it refers to (an image
/// that isn't there becomes its alt text and a note). Nothing is linked.
fn import_file(path: &Path) -> Result<ConvertedDocument, String> {
    let shown = path.display().to_string();
    let data = std::fs::read(path).map_err(|e| format!("{shown}: {e}"))?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    if is_mycel(path) {
        let bundle = bundle::unpack(&shown, &data)?;
        let packages = format!("{}/", mycel_world::BUNDLED_PACKAGES);
        return Ok(ConvertedDocument {
            source: bundle.source,
            title: Some(bundle.title),
            files: bundle
                .files
                .into_iter()
                .filter(|(rel, _)| !rel.starts_with(&packages))
                .map(|(path, data)| DocumentFile { path, data })
                .collect(),
            ..ConvertedDocument::default()
        });
    }
    if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("typ")) {
        let source = String::from_utf8(data).map_err(|_| format!("{shown} is not a UTF-8 text file"))?;
        let root = path.parent().unwrap_or(Path::new("/"));
        let references = referenced_files(root, &name, &source);
        return Ok(ConvertedDocument {
            files: read_beside(path, &references),
            source,
            title: Some(stem),
            references,
            notes: Vec::new(),
        });
    }
    let first = convert_bytes(&name, &data, None)?;
    let found = read_beside(path, &first.references);
    let mut converted = if found.len() < first.references.len() {
        // Converted again knowing which are missing: they become alt text.
        let present: Vec<String> = found.iter().map(|f| f.path.clone()).collect();
        convert_bytes(&name, &data, Some(&present))?
    } else {
        first
    };
    converted.title = converted.title.or(Some(stem));
    converted.files.extend(found);
    Ok(converted)
}

/// `.typ` and `.mycel` files: opening, saving, the recent list and outside
/// changes.
#[module]
pub struct Files;

#[module]
impl Files {
    /// Asks for a `.typ` or `.mycel` file with the system's dialog and opens
    /// it; `null` when the user cancels.
    pub async fn open_dialog(sys: System) -> Result<Option<Opened>, String> {
        locate_recent(&sys);
        let picked = pick_paths(
            OpenDialog::files()
                .filter(FileFilter::new("Mycel and Typst", ["mycel", "typ"]))
                .button_label("Open"),
        )
        .await
        .map_err(|e| e.to_string())?;
        let Some(path) = picked.and_then(|paths| paths.into_iter().next()) else {
            return Ok(None);
        };
        open(&path).map(Some)
    }

    /// Asks for a `.docx`, Markdown, `.typ` or `.mycel` file with the
    /// system's dialog and reads it for an import (a copy: nothing is
    /// linked, and it isn't added to the recent list); `null` when the user
    /// cancels. A `.docx` or Markdown file is converted, and the files next
    /// to it that it refers to come along; one that isn't there becomes its
    /// alt text and a note.
    pub async fn import_dialog() -> Result<Option<ConvertedDocument>, String> {
        let picked = pick_paths(
            OpenDialog::files()
                .filter(FileFilter::new("Documents", IMPORT_EXTENSIONS))
                .filter(FileFilter::new("Word", ["docx"]))
                .filter(FileFilter::new("Markdown", ["md", "markdown"]))
                .filter(FileFilter::new("Mycel and Typst", ["mycel", "typ"]))
                .button_label("Import"),
        )
        .await
        .map_err(|e| e.to_string())?;
        let Some(path) = picked.and_then(|paths| paths.into_iter().next()) else {
            return Ok(None);
        };
        blocking(move || import_file(&path).map(Some))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Converts `.docx` or Markdown document `name` (`data`, a dropped
    /// file) into Typst; `present` are the files next to it the caller has
    /// (a Markdown image not among them becomes its alt text), and `null`
    /// keeps every image. An error, with a message for people, for an
    /// unknown format or a broken file.
    pub async fn convert(
        name: String,
        data: Vec<u8>,
        present: Option<Vec<String>>,
    ) -> Result<ConvertedDocument, String> {
        blocking(move || convert_bytes(&name, &data, present.as_deref()))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Reads the files and folders dropped on the app (absolute `paths`)
    /// for an import, as main's `dropEntries`: a file under its name, a
    /// folder's files under the folder's name (`thesis/img/a.png`). Left
    /// out at any depth: `.git`, `node_modules`, `__MACOSX`, `.DS_Store`,
    /// files over 25 MB and, inside a folder, symbolic links (a dropped path
    /// that is a link is followed: the user named it); reading stops at
    /// 200 MB in all. Nothing is opened, linked, granted or put in Recent:
    /// the bytes are for a copy. An error, with a message for people, for a
    /// relative path or one that doesn't exist.
    ///
    /// The paths are the UI's, the one exception to the module header's rule:
    /// NSH hands a drop to the view that listens (`onFileDrop`, here the TS
    /// sidebar), and nsh-core 0.8.1 shows no hook for a module to see it, so
    /// this reads any absolute path it is handed.
    pub async fn read_dropped(paths: Vec<String>) -> Result<Vec<DroppedFile>, String> {
        blocking(move || read_dropped_paths(&paths))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Opens file `path` the system handed the app (the command line, the
    /// file manager, a second launch): an absolute path to a `.typ` or
    /// `.mycel` file, nothing else. It joins the recent list; the `path` of
    /// what it returns is the canonical one the other calls take.
    pub async fn open_path(path: String, sys: System) -> Result<Opened, String> {
        locate_recent(&sys);
        let file = PathBuf::from(&path);
        if !file.is_absolute() || !is_document(&file) {
            return Err(format!("{path} isn't a .typ or .mycel file"));
        }
        blocking(move || open(&file))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Opens a file of the recent list. When it fails the error is a
    /// message for people; a file that no longer exists leaves the list
    /// (main's `recent::open_failed`).
    pub fn open_recent(path: String, sys: System) -> Result<Opened, String> {
        locate_recent(&sys);
        if !load_recent().contains(&path) {
            return Err(format!("{path} isn't in the recent list"));
        }
        open(Path::new(&path)).map_err(|e| recent_open_failed(&path, &e))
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
        update_recent(|list| {
            list.clear();
            true
        });
    }

    /// Saves `source` to opened file `path`: `"saved"`, or `"changed"` when
    /// the file changed on disk since Mycel last read or wrote it, and
    /// nothing was written (`force` overwrites it). A `.mycel` file is
    /// written with its files, the packages engine `engine_id`'s last
    /// compile used and a thumbnail of its first page: the files of the
    /// workspace page linked to it, else those it carried when opened. A
    /// save updates the page's link.
    pub async fn save(
        path: String,
        source: String,
        force: bool,
        engine_id: u32,
        sys: System,
    ) -> Result<String, String> {
        known(&path)?;
        // No workspace (no data folder) is no linked page.
        let workspace = crate::workspace::handle(&sys).ok();
        blocking(move || {
            let linked = match &workspace {
                Some(workspace) if is_mycel(Path::new(&path)) => crate::workspace::linked_bundle(workspace, &path)?,
                _ => None,
            };
            let (outcome, data) = save_document(&path, &source, force, engine_id, linked)?;
            if outcome == "saved" {
                crate::workspace::note_saved(&path, &data, &source)?;
            }
            Ok(outcome)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Page `source` titled `title` as a `.mycel` file's bytes, for Export:
    /// with the files of opened file `from` (a linked page's own, when it
    /// has one), else those of the workspace page open in engine
    /// `engine_id`; the packages that engine's last compile used, and a
    /// thumbnail of its first page. Nothing is written or linked.
    pub async fn bundle(
        source: String,
        title: String,
        from: Option<String>,
        engine_id: u32,
        sys: System,
    ) -> Result<Vec<u8>, String> {
        if let Some(from) = &from {
            known(from)?;
        }
        let workspace = crate::workspace::handle(&sys).ok();
        blocking(move || {
            let linked = match (&workspace, &from) {
                (Some(workspace), Some(from)) => crate::workspace::linked_bundle(workspace, from)?,
                _ => None,
            };
            let files = match (linked, &from, &workspace) {
                (Some((_, files)), _, _) => files,
                (None, Some(from), _) => files_of(from, &source)?.to_vec(),
                (None, None, Some(workspace)) => {
                    crate::workspace::engine_page_files(workspace, engine_id)?
                }
                (None, None, None) => Vec::new(),
            };
            pack(engine_id, &title, &source, &files)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Shows opened file `path`, or a file in a folder added to Mycel (a
    /// folder project's), in the system's file manager (its folder).
    pub async fn reveal(path: String, sys: System) -> Result<(), String> {
        crate::project::locate(&sys);
        if known(&path).is_err() {
            let real = dunce::canonicalize(&path).map_err(|e| format!("{path}: {e}"))?;
            if !crate::project::is_granted(&real) {
                return Err(format!("{path} wasn't opened in Mycel"));
            }
        }
        reveal_path(path).await
    }

    /// Renames opened file `path` to `name` (same folder and extension,
    /// never over a file); its linked page, if any, follows. Resolves the
    /// new path.
    pub async fn rename(path: String, name: String, sys: System) -> Result<String, String> {
        let workspace = crate::workspace::handle(&sys).ok();
        blocking(move || {
            let to = rename_opened(&path, &name)?;
            if let Some(workspace) = workspace {
                crate::workspace::move_link(&workspace, &path, &to)?;
            }
            Ok(to)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Makes an ordinary workspace page from the page linked to opened file
    /// `path`: its blocks, template and files as the page holds them now,
    /// unsaved changes included (flush the editor's pending edits first);
    /// the file stays open. Resolves the new page's id.
    pub async fn copy_into_workspace(path: String, sys: System) -> Result<String, String> {
        known(&path)?;
        let workspace = crate::workspace::handle(&sys)?;
        blocking(move || crate::workspace::copy_linked(&workspace, &path))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Stops tracking opened file `path`: it may no longer be saved, checked
    /// or read (the file stays on disk; a watch stops with its own `Stop`).
    pub fn close(path: String) {
        lock(opened()).remove(&path);
        lock(carried()).remove(&path);
    }

    /// Asks where to save `source`, titled `title`, with the system's
    /// dialog, saves it there and opens that file; `null` when the user
    /// cancels. The name picked decides the format: a `.mycel` file takes
    /// the page's files along (those of opened file `from`, else those of
    /// the workspace page open in engine `engine_id`) and the packages that
    /// engine used; a `.typ` file saved from a `.mycel` one or a workspace
    /// page gets its files next to it, where there are none of those names
    /// yet.
    pub async fn save_as(
        source: String,
        title: String,
        from: Option<String>,
        engine_id: u32,
        sys: System,
    ) -> Result<Option<Opened>, String> {
        locate_recent(&sys);
        if let Some(from) = &from {
            known(from)?;
        }
        // A new document becomes a .mycel file, like the web app's pages.
        let extension = match &from {
            Some(from) if !is_mycel(Path::new(from)) => "typ",
            _ => "mycel",
        };
        let picked = pick_save_path(
            SaveDialog::new()
                .filter(FileFilter::new("Mycel", ["mycel"]))
                .filter(FileFilter::new("Typst", ["typ"]))
                .file_name(format!("{}.{extension}", title_stem(&title))),
        )
        .await
        .map_err(|e| e.to_string())?;
        let Some(mut path) = picked else {
            return Ok(None);
        };
        if path.extension().is_none() {
            path.set_extension(extension);
        }
        let workspace = crate::workspace::handle(&sys).ok();
        blocking(move || {
            let files = match (&from, &workspace) {
                (Some(from), _) => files_of(from, &source)?,
                // A workspace page leaving for a file takes its files along.
                (None, Some(workspace)) => Arc::new(crate::workspace::engine_page_files(workspace, engine_id)?),
                (None, None) => Arc::default(),
            };
            if is_mycel(&path) {
                write_atomically(&path, &pack(engine_id, &title, &source, &files)?)?;
            } else {
                write_atomically(&path, source.as_bytes())?;
                if from.as_deref().is_none_or(|f| is_mycel(Path::new(f))) {
                    unpack_beside(&path, &files);
                }
            }
            open(&path)
        })
        .await
        .map_err(|e| e.to_string())?
        .map(Some)
    }

    /// Asks where to save `data` (an export: a PDF, a `.zip`) with the
    /// system's dialog, suggesting file name `name`, and writes it there;
    /// returns the path, or `null` when the user cancels. The file isn't
    /// opened: Mycel doesn't track it.
    pub async fn save_bytes(name: String, data: Vec<u8>) -> Result<Option<String>, String> {
        let mut dialog = SaveDialog::new().file_name(name.clone());
        if let Some(extension) = Path::new(&name).extension().and_then(|e| e.to_str()) {
            dialog = dialog.filter(FileFilter::new(extension.to_uppercase(), [extension]));
        }
        let picked = pick_save_path(dialog).await.map_err(|e| e.to_string())?;
        let Some(path) = picked else {
            return Ok(None);
        };
        blocking(move || {
            write_atomically(&path, &data)?;
            Ok(Some(path.to_string_lossy().into_owned()))
        })
        .await
        .map_err(|e| e.to_string())?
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

    /// Gives engine `engine_id` the page's files of opened file `path`, each
    /// at `/` + its path, as Typst resolves them from the page (`/doc.typ`):
    /// all a `.mycel` file carries (its packages under `/packages/`, where
    /// the engine looks first), or the files in a `.typ` file's folder that
    /// `source` (its text in the editor) refers to. What the engine was
    /// given before and isn't now goes. Returns the files given.
    pub async fn load(engine_id: u32, path: String, source: String) -> Result<Vec<String>, String> {
        known(&path)?;
        let engine = crate::engine(engine_id);
        blocking(move || give(engine_id, &engine, &files_of(&path, &source)?))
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

/// Saves `source` to opened file `path` as [`Files::save`] does, `linked`
/// being the title and files of the workspace page linked to it (a
/// `.mycel` file's); returns the outcome and the bytes meant for the file.
fn save_document(
    path: &str,
    source: &str,
    force: bool,
    engine_id: u32,
    linked: Option<(String, Vec<File>)>,
) -> Result<(String, Vec<u8>), String> {
    let data = if is_mycel(Path::new(path)) {
        let (title, files) = match linked {
            Some((title, mut files)) => {
                // The packages the file carried go back with it.
                files.extend(carried_packages(path)?);
                (title, files)
            }
            None => match carried_of(path)? {
                Some(carried) => (carried.title, carried.files.to_vec()),
                None => (
                    Path::new(path)
                        .file_stem()
                        .map(|s| s.to_string_lossy().into_owned())
                        .unwrap_or_default(),
                    Vec::new(),
                ),
            },
        };
        pack(engine_id, &title, source, &files)?
    } else {
        source.as_bytes().to_vec()
    };
    let outcome = save(path, &data, force)?;
    Ok((outcome, data))
}

/// Reads the `.typ` or `.mycel` file at `path`, remembers it as opened and
/// puts it first in the recent list.
pub(crate) fn open(path: &Path) -> Result<Opened, String> {
    let path = dunce::canonicalize(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let bytes = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    let key = path.display().to_string();
    let (title, source, files) = if is_mycel(&path) {
        let bundle = bundle::unpack(&key, &bytes)?;
        let files = bundle
            .files
            .iter()
            .map(|(rel, _)| rel.clone())
            .filter(|rel| !rel.starts_with(&format!("{}/", mycel_world::BUNDLED_PACKAGES)))
            .collect();
        lock(carried()).insert(
            key.clone(),
            Carried {
                title: bundle.title.clone(),
                files: Arc::new(bundle.files),
            },
        );
        (bundle.title, bundle.source, files)
    } else {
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
        (title, source, files)
    };
    lock(opened()).insert(key.clone(), Some(bytes));
    remember(&key);
    Ok(Opened {
        path: key,
        title,
        source,
        files,
    })
}

/// `title` as a file name's stem: without a `.typ` or `.mycel` it already
/// ends with, and without characters no file name may hold.
pub(crate) fn title_stem(title: &str) -> String {
    let stem = title.trim_end_matches(".typ").trim_end_matches(".mycel");
    let clean: String = stem
        .chars()
        .map(|c| {
            if matches!(c, '/' | '\\' | ':' | '\0') {
                '-'
            } else {
                c
            }
        })
        .collect();
    match clean.trim() {
        "" => "Untitled".to_owned(),
        clean => clean.to_owned(),
    }
}

/// Writes a `.mycel` file's page files next to `.typ` file `path`, so it
/// still finds them; a file already there is never replaced, and bundled
/// packages stay out (Typst downloads them).
fn unpack_beside(path: &Path, files: &[File]) {
    let Some(root) = path.parent() else { return };
    let packages = format!("{}/", mycel_world::BUNDLED_PACKAGES);
    for (rel, bytes) in files.iter().filter(|(rel, _)| !rel.starts_with(&packages)) {
        let Some(target) = inside(root, rel) else {
            continue;
        };
        if target.exists() {
            continue;
        }
        if let Some(dir) = target.parent()
            && let Err(e) = std::fs::create_dir_all(dir)
        {
            log::warn!("{}: {e}", dir.display());
            continue;
        }
        if let Err(e) = write_atomically(&target, bytes) {
            log::warn!("{e}");
        }
    }
}

/// What Mycel last read or wrote at opened file `path`.
pub(crate) fn known(path: &str) -> Result<Option<Vec<u8>>, String> {
    lock(opened())
        .get(path)
        .cloned()
        .ok_or_else(|| format!("{path} wasn't opened in Mycel"))
}

/// Renames opened file `path` to `name`, a plain file name with the same
/// extension, in the same folder and never over another file (main's
/// `rename_linked`); what Mycel knows of the file moves along. Returns the
/// new path.
pub(crate) fn rename_opened(path: &str, name: &str) -> Result<String, String> {
    // Not while a save writes the file.
    let _writing = lock(&WRITES);
    known(path)?;
    let from = PathBuf::from(path);
    let named = Path::new(name);
    // One plain name: no folders, not `.` or `..` (those have no `file_name`).
    let plain = !name.contains(['/', '\\']) && named.file_name() == Some(std::ffi::OsStr::new(name));
    let same_kind = named.extension().map(std::ffi::OsStr::to_ascii_lowercase)
        == from.extension().map(std::ffi::OsStr::to_ascii_lowercase);
    if !plain || !same_kind || named.file_stem().is_none_or(std::ffi::OsStr::is_empty) {
        return Err(format!("“{name}” isn't a name for this file: keep its extension, no folders"));
    }
    let to = from.with_file_name(name);
    if to == from {
        return Ok(path.to_owned());
    }
    // `rename` replaces an existing file; refuse instead. On a
    // case-insensitive disk a change of case finds the file itself.
    if to.exists() && dunce::canonicalize(&to).ok() != dunce::canonicalize(&from).ok() {
        return Err(format!("there is a file named “{name}” already"));
    }
    std::fs::rename(&from, &to).map_err(|e| format!("{path}: {e}"))?;
    let to = to.display().to_string();
    let mut opened = lock(opened());
    if let Some(disk) = opened.remove(path) {
        opened.insert(to.clone(), disk);
    }
    let mut carried = lock(carried());
    if let Some(packages) = carried.remove(path) {
        carried.insert(to.clone(), packages);
    }
    Ok(to)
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
pub(crate) fn read_if_exists(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

/// Writes `data` to `path` through a temporary file in the same folder, so
/// a crash never leaves half a file.
pub(crate) fn write_atomically(path: &Path, data: &[u8]) -> Result<(), String> {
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

/// Every string literal in Typst `source` (code and markup): the paths in
/// `image("photo.png")`, `bibliography("refs.bib")`, `include "ch1.typ"`.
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
/// through string literals, following referenced `.typ` files too, as Typst
/// resolves them: relative to the referring file, or to `root` when they
/// start with `/`. Only existing regular files inside `root` count, at most
/// [`MAX_FILES`] of up to [`MAX_FILE_BYTES`] each: opening
/// `~/Downloads/x.typ` mustn't take all of Downloads along.
pub(crate) fn referenced_files(root: &Path, main_name: &str, main: &str) -> Vec<String> {
    let Ok(root) = dunce::canonicalize(root) else {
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
            let Ok(resolved) = dunce::canonicalize(&candidate) else {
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
pub(crate) fn locate_recent(sys: &System) {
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

/// Changes the recent list with `change`, which says whether it changed
/// it; one change at a time, so two calls never lose each other's.
fn update_recent(change: impl FnOnce(&mut Vec<String>) -> bool) -> bool {
    static CHANGING: Mutex<()> = Mutex::new(());
    let _changing = lock(&CHANGING);
    let mut list = load_recent();
    let changed = change(&mut list);
    if changed {
        save_recent(&list);
    }
    changed
}

/// Puts `path` first in the recent list.
fn remember(path: &str) {
    update_recent(|list| {
        list.retain(|p| p != path);
        list.insert(0, path.to_owned());
        list.truncate(MAX_RECENT);
        true
    });
}

/// Opening recent file `path` failed with `error`: what to tell the user.
/// A file that no longer exists leaves the recent list, and the message
/// says so (main's `recent::open_failed`).
fn recent_open_failed(path: &str, error: &str) -> String {
    let file = Path::new(path);
    let name = file
        .file_name()
        .map_or_else(|| path.to_owned(), |n| n.to_string_lossy().into_owned());
    if file.exists() {
        return format!("Couldn't open {name}: {error}");
    }
    let removed = update_recent(|list| {
        let before = list.len();
        list.retain(|known| known != path);
        list.len() != before
    });
    let tail = if removed {
        " It was removed from Open Recent."
    } else {
        ""
    };
    format!("{name} doesn't exist any more.{tail}")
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

    #[cfg(unix)]
    fn paths(found: &[DroppedFile]) -> Vec<&str> {
        found.iter().map(|f| f.path.as_str()).collect()
    }

    // Symlinks need admin rights or developer mode on Windows: these run on Unix.
    #[cfg(unix)]
    #[test]
    fn a_dropped_folder_should_come_under_its_name_without_git_links_or_big_files() {
        let dir = folder("drop-folder");
        let thesis = dir.join("thesis");
        std::fs::create_dir_all(thesis.join("img")).unwrap();
        std::fs::create_dir_all(thesis.join(".git")).unwrap();
        std::fs::create_dir_all(thesis.join("node_modules/pkg")).unwrap();
        std::fs::write(thesis.join("main.typ"), "= Thesis").unwrap();
        std::fs::write(thesis.join("img/a.png"), [0x89, b'P']).unwrap();
        std::fs::write(thesis.join(".git/HEAD"), "ref: refs/heads/main").unwrap();
        std::fs::write(thesis.join("node_modules/pkg/x.typ"), "no").unwrap();
        std::fs::write(thesis.join(".DS_Store"), "no").unwrap();
        std::fs::write(dir.join("outside.typ"), "secret").unwrap();
        std::os::unix::fs::symlink(dir.join("outside.typ"), thesis.join("link.typ")).unwrap();
        std::os::unix::fs::symlink(&dir, thesis.join("up")).unwrap();
        let big = std::fs::File::create(thesis.join("big.pdf")).unwrap();
        big.set_len(26 * 1024 * 1024).unwrap();

        let found = read_dropped_paths(&[thesis.to_string_lossy().into_owned()]).unwrap();
        assert_eq!(paths(&found), ["thesis/img/a.png", "thesis/main.typ"]);
        assert_eq!(found[1].data, b"= Thesis");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_dropped_file_or_link_should_come_under_its_own_name() {
        let dir = folder("drop-file");
        std::fs::write(dir.join("notes.md"), "# Notes").unwrap();
        std::fs::create_dir_all(dir.join("real/sub")).unwrap();
        std::fs::write(dir.join("real/sub/a.typ"), "= A").unwrap();
        // Links the user dropped (or picked) are followed; those inside a folder aren't.
        std::os::unix::fs::symlink(dir.join("notes.md"), dir.join("link.md")).unwrap();
        std::os::unix::fs::symlink(dir.join("real"), dir.join("shortcut")).unwrap();
        let found = read_dropped_paths(&[
            dir.join("notes.md").to_string_lossy().into_owned(),
            dir.join("link.md").to_string_lossy().into_owned(),
            dir.join("shortcut").to_string_lossy().into_owned(),
        ])
        .unwrap();
        assert_eq!(paths(&found), ["notes.md", "link.md", "shortcut/sub/a.typ"]);
        assert_eq!(found[1].data, b"# Notes");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_dropped_path_should_be_refused_when_relative_or_gone() {
        let relative = read_dropped_paths(&["thesis/main.typ".into()]).unwrap_err();
        assert!(relative.contains("isn't a full path"), "{relative}");
        let dir = folder("drop-gone");
        let gone = read_dropped_paths(&[dir.join("gone.typ").to_string_lossy().into_owned()]).unwrap_err();
        assert_eq!(gone, "gone.typ doesn't exist any more.");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_drop_should_stop_adding_files_once_the_total_is_reached() {
        let mut dropped = Dropped {
            total: MAX_DROP_BYTES - 4,
            ..Dropped::default()
        };
        let dir = folder("drop-full");
        std::fs::write(dir.join("a.typ"), "four").unwrap();
        std::fs::create_dir_all(dir.join("b")).unwrap();
        std::fs::write(dir.join("b/b.typ"), "x").unwrap();
        std::fs::write(dir.join("c.typ"), "").unwrap();
        dropped.walk(&dir, "d");
        // a.typ fills the total exactly; b.typ doesn't fit, and nothing after it is added.
        assert_eq!(paths(&dropped.found), ["d/a.typ"]);
        assert!(dropped.full);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_imported_markdown_file_should_take_the_images_beside_it_and_note_the_missing() {
        let dir = folder("import-md");
        std::fs::write(dir.join("pic.png"), [0x89, b'P', b'N', b'G']).unwrap();
        let md = dir.join("notes.md");
        std::fs::write(&md, "# Notes\n\n![here](pic.png)\n\n![gone](lost.png)\n").unwrap();
        let imported = import_file(&md).unwrap();
        assert_eq!(imported.title.as_deref(), Some("notes"));
        assert_eq!(
            imported.files,
            [DocumentFile {
                path: "pic.png".into(),
                data: vec![0x89, b'P', b'N', b'G'],
            }]
        );
        assert!(imported.source.contains("pic.png"), "{}", imported.source);
        assert!(!imported.source.contains("lost.png"), "the missing image is its alt text: {}", imported.source);
        assert!(!imported.notes.is_empty(), "the missing image is noted");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_imported_typ_file_should_come_as_it_is_with_its_files_and_nothing_opened() {
        let dir = folder("import-typ");
        std::fs::write(dir.join("ch1.typ"), "= One").unwrap();
        let main = dir.join("paper.typ");
        std::fs::write(&main, "#include \"ch1.typ\"").unwrap();
        let imported = import_file(&main).unwrap();
        assert_eq!(imported.source, "#include \"ch1.typ\"");
        assert_eq!(imported.title.as_deref(), Some("paper"));
        assert_eq!(imported.files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), ["ch1.typ"]);
        assert!(known(&main.display().to_string()).is_err(), "a copy, never an opened file");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn converting_an_unknown_format_should_say_so() {
        let error = convert_bytes("notes.odt", b"x", None).unwrap_err();
        assert!(error.contains("isn't a .docx or Markdown file"), "{error}");
    }

    #[test]
    fn rename_should_move_an_opened_file_and_what_is_known_of_it() {
        let dir = folder("rename");
        let from = dir.join("a.typ").display().to_string();
        std::fs::write(&from, "= A").unwrap();
        seed_known(&from, Some(b"= A".to_vec()));
        let to = rename_opened(&from, "b.typ").unwrap();
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "= A");
        assert!(known(&from).is_err(), "the old path is no opened file now");
        assert_eq!(known(&to).unwrap(), Some(b"= A".to_vec()));
    }

    #[test]
    fn rename_should_refuse_folders_other_extensions_and_a_taken_name() {
        let dir = folder("rename-refused");
        let from = dir.join("a.typ").display().to_string();
        std::fs::write(&from, "= A").unwrap();
        std::fs::write(dir.join("taken.typ"), "x").unwrap();
        seed_known(&from, None);
        for name in ["sub/b.typ", "b.md", ".typ", "..", "taken.typ"] {
            assert!(rename_opened(&from, name).is_err(), "{name}");
        }
        assert!(rename_opened(&dir.join("never.typ").display().to_string(), "n.typ").is_err(), "not opened");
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
    fn a_mycel_file_opens_with_its_files_and_saves_them_back() {
        let dir = folder("mycel");
        let file = dir.join("notes.mycel");
        let carried = [("pic.svg".to_owned(), b"<svg/>".to_vec())];
        std::fs::write(
            &file,
            bundle::pack("My notes", "= One", &carried, &[], None).unwrap(),
        )
        .unwrap();
        let opened = open(&file).unwrap();
        assert_eq!(
            (opened.title.as_str(), opened.source.as_str()),
            ("My notes", "= One")
        );
        assert_eq!(opened.files, ["pic.svg"]);
        assert_eq!(*files_of(&opened.path, "").unwrap(), carried);
        // Engine 99: nothing compiled, so no packages and no thumbnail.
        let data = pack(99, "My notes", "= Two", &files_of(&opened.path, "").unwrap()).unwrap();
        assert_eq!(save(&opened.path, &data, false).unwrap(), "saved");
        let again = bundle::unpack("notes.mycel", &std::fs::read(&file).unwrap()).unwrap();
        assert_eq!(
            (again.source.as_str(), again.files),
            ("= Two", carried.to_vec())
        );
    }

    #[test]
    fn a_mycel_file_saved_as_typ_leaves_its_files_beside_it() {
        let dir = folder("beside");
        std::fs::write(dir.join("pic.svg"), "mine").unwrap();
        let files = [
            ("pic.svg".to_owned(), b"theirs".to_vec()),
            ("ch/one.typ".to_owned(), b"= One".to_vec()),
            ("packages/preview/x/1.0.0/lib.typ".to_owned(), Vec::new()),
        ];
        unpack_beside(&dir.join("doc.typ"), &files);
        assert_eq!(
            std::fs::read_to_string(dir.join("pic.svg")).unwrap(),
            "mine"
        );
        assert_eq!(
            std::fs::read_to_string(dir.join("ch/one.typ")).unwrap(),
            "= One"
        );
        assert!(!dir.join("packages").exists());
    }

    #[test]
    fn titles_become_file_names() {
        assert_eq!(title_stem("a/b: c.typ"), "a-b- c");
        assert_eq!(title_stem("  "), "Untitled");
    }

    #[test]
    fn only_typ_and_mycel_files_count_as_documents() {
        assert!(is_document(Path::new("/a/notes.TYP")));
        assert!(is_document(Path::new("/a/notes.mycel")));
        assert!(!is_document(Path::new("/etc/passwd")));
        assert!(!is_document(Path::new("/a/report.docx")));
    }

    #[test]
    fn only_opened_files_are_known() {
        assert!(known("/etc/passwd").is_err());
    }

    #[test]
    fn a_seed_should_not_replace_what_this_run_read() {
        let path = "/seeded/only-once.typ";
        seed_known(path, Some(b"old".to_vec()));
        seed_known(path, Some(b"older".to_vec()));
        assert_eq!(known(path).unwrap().as_deref(), Some(&b"old"[..]));
    }

    #[test]
    fn a_linked_mycel_file_should_unpack_its_files_after_a_restart() {
        let dir = folder("seeded-mycel");
        let file = dir.join("kept.mycel");
        let carried_files = [("pic.svg".to_owned(), b"<svg/>".to_vec())];
        let bytes = bundle::pack("Kept", "= One", &carried_files, &[], None).unwrap();
        let path = file.display().to_string();
        // A restart: known from the link, never opened this run.
        seed_known(&path, Some(bytes));
        let unpacked = carried_of(&path).unwrap().unwrap();
        assert_eq!((unpacked.title.as_str(), unpacked.files.as_slice()), ("Kept", &carried_files[..]));
        let contents = contents(&path).unwrap();
        assert_eq!((contents.source.as_str(), contents.files.len()), ("= One", 1));
    }

    #[test]
    fn a_linked_mycel_file_s_packages_should_compile_offline_until_another_page_shows() {
        let dir = folder("carried-packages");
        let path = dir.join("offline.mycel").display().to_string();
        let package = bundle::Package {
            spec: "@preview/mycel-nowhere:0.1.0".into(),
            files: vec![
                (
                    "typst.toml".into(),
                    b"[package]\nname = \"mycel-nowhere\"\nversion = \"0.1.0\"\nentrypoint = \"lib.typ\"\n".to_vec(),
                ),
                ("lib.typ".into(), b"#let hi = [Hi]".to_vec()),
            ],
        };
        let bytes = bundle::pack("Offline", "x", &[], &[package], None).unwrap();
        seed_known(&path, Some(bytes));
        let carried = carried_packages(&path).unwrap();
        assert_eq!(carried.len(), 2);
        let (id, engine) = (4242, crate::engine(4242));
        give(id, &engine, &carried).unwrap();
        let compile = || {
            let mut engine = lock(&engine);
            engine.world.set_main("#import \"@preview/mycel-nowhere:0.1.0\": hi\n#hi");
            let output = engine.compile();
            (output.ok, output.requests.len())
        };
        assert_eq!(compile(), (true, 0));
        give(id, &engine, &[]).unwrap();
        assert_eq!(compile(), (false, 1));
    }

    #[test]
    fn a_linked_mycel_file_should_save_with_its_page_s_title_and_files_and_its_packages() {
        let dir = folder("linked-save");
        let file = dir.join("linked.mycel");
        let package = bundle::Package {
            spec: "@preview/kept:1.0.0".into(),
            files: vec![("lib.typ".into(), b"#let x = 1".to_vec())],
        };
        let old = [("old.svg".to_owned(), b"<svg/>".to_vec())];
        std::fs::write(&file, bundle::pack("Old", "= One", &old, &[package], None).unwrap()).unwrap();
        let path = open(&file).unwrap().path;
        let page_files = vec![("new.png".to_owned(), b"png".to_vec())];
        let (outcome, _) = save_document(&path, "= Two", false, 98, Some(("Linked page".into(), page_files))).unwrap();
        let again = bundle::unpack("linked.mycel", &std::fs::read(&file).unwrap()).unwrap();
        let mut rels: Vec<&str> = again.files.iter().map(|(rel, _)| rel.as_str()).collect();
        rels.sort_unstable();
        assert_eq!(
            (outcome.as_str(), again.title.as_str(), again.source.as_str(), rels),
            ("saved", "Linked page", "= Two", vec!["new.png", "packages/preview/kept/1.0.0/lib.typ"])
        );
    }

    #[test]
    fn a_linked_file_should_save_again_after_a_restart_and_refuse_an_outside_change() {
        let dir = folder("save-restart-save");
        let file = dir.join("page.typ");
        std::fs::write(&file, "= One").unwrap();
        let path = open(&file).unwrap().path;
        assert_eq!(save(&path, b"= Two", false).unwrap(), "saved");
        // A restart: this run's memory is gone; the link seeds what was written.
        lock(opened()).remove(&path);
        seed_known(&path, Some(b"= Two".to_vec()));
        assert_eq!(save(&path, b"= Three", false).unwrap(), "saved");
        assert_eq!(save(&path, b"= Four", false).unwrap(), "saved");
        std::fs::write(&file, "= Theirs").unwrap();
        assert_eq!(save(&path, b"= Five", false).unwrap(), "changed");
        reread(&path).unwrap();
        assert_eq!(save(&path, b"= Five", false).unwrap(), "saved");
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

#[cfg(test)]
mod recent_tests {
    use super::*;

    #[test]
    fn a_recent_file_that_is_gone_should_leave_the_list_and_say_so() {
        let dir = std::env::temp_dir().join(format!("mycel-native-gone-{}", std::process::id()));
        let gone = dir.join("gone-recent.typ").display().to_string();
        remember(&gone);
        assert_eq!(
            recent_open_failed(&gone, "No such file"),
            "gone-recent.typ doesn't exist any more. It was removed from Open Recent."
        );
        assert!(!load_recent().contains(&gone));
        assert_eq!(
            recent_open_failed(&gone, "No such file"),
            "gone-recent.typ doesn't exist any more."
        );
    }

    #[test]
    fn a_recent_file_that_exists_but_fails_should_stay_listed() {
        let here = concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.toml");
        remember(here);
        assert_eq!(recent_open_failed(here, "bad"), "Couldn't open Cargo.toml: bad");
        assert!(load_recent().contains(&here.to_owned()));
    }
}
