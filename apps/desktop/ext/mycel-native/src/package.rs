//! A Typst package the user adds to the workspace's library, from a `.zip`
//! or `.tar.gz` of its folder or from the folder itself: the web app's
//! `planPackage` and `tarGz` (`apps/web/src/utils/packages.ts`) in Rust.
//! The shallowest `typst.toml` is the package's root; files outside it,
//! version control, hidden and oversized files are left out, and what is
//! kept is packed as the `.tar.gz` the engine loads packages from.

use std::io::{Cursor, Read as _};
use std::path::Path;

use crate::bundle::{File, is_project_path};

/// Files bigger than this are left out (the web app's limit).
const MAX_FILE_BYTES: u64 = 25 * 1024 * 1024;
/// Reading stops beyond this many bytes in all (archive bombs).
const MAX_TOTAL_BYTES: u64 = 200 * 1024 * 1024;
/// Reading stops beyond this many files.
const MAX_FILES: usize = 5000;
/// Folders and files never packed (version control, OS clutter).
const SKIPPED: [&str; 5] = [".git", ".github", "node_modules", ".DS_Store", "__MACOSX"];

/// A package ready to store.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Planned {
    /// `@local/name:version`.
    pub spec: String,
    pub name: String,
    pub version: String,
    pub description: String,
    /// Whether it has a `[template]` section.
    pub is_template: bool,
    /// The kept files, packed as a `.tar.gz`.
    pub archive: Vec<u8>,
    /// The template thumbnail's bytes, when the manifest names one that exists.
    pub thumbnail: Option<Vec<u8>>,
    /// How many files were left out.
    pub skipped: usize,
}

/// Reads at most `MAX_FILE_BYTES + 1` bytes of `reader`: `None` when it holds more.
fn read_capped(reader: impl std::io::Read, what: &str) -> Result<Option<Vec<u8>>, String> {
    let mut data = Vec::new();
    reader
        .take(MAX_FILE_BYTES + 1)
        .read_to_end(&mut data)
        .map_err(|e| format!("{what}: {e}"))?;
    Ok((data.len() as u64 <= MAX_FILE_BYTES).then_some(data))
}

/// Counts what has been read, refusing an archive that holds too much.
struct Budget {
    files: usize,
    bytes: u64,
}

impl Budget {
    fn take(&mut self, file_name: &str, size: usize) -> Result<(), String> {
        self.files += 1;
        self.bytes += size as u64;
        if self.files > MAX_FILES || self.bytes > MAX_TOTAL_BYTES {
            return Err(format!(
                "{file_name} holds more than {MAX_FILES} files or {} MB",
                MAX_TOTAL_BYTES / 1024 / 1024
            ));
        }
        Ok(())
    }
}

/// The files of archive `data` (a `.zip`, or a `.tar.gz` / `.tgz`, told
/// apart by their first bytes) at their paths, and how many were left out
/// (a path that isn't a plain relative one, a file over 25 MB).
pub(crate) fn unpack(file_name: &str, data: &[u8]) -> Result<(Vec<File>, usize), String> {
    let mut budget = Budget { files: 0, bytes: 0 };
    let mut files = Vec::new();
    let mut skipped = 0;
    if data.starts_with(b"PK") {
        let mut zip = zip::ZipArchive::new(Cursor::new(data))
            .map_err(|e| format!("{file_name} isn't a zip file: {e}"))?;
        for i in 0..zip.len() {
            let entry = zip.by_index(i).map_err(|e| format!("{file_name}: {e}"))?;
            if entry.is_dir() {
                continue;
            }
            let Ok(path) = entry.name().map(|n| n.trim_start_matches("./").to_owned()) else {
                skipped += 1;
                continue;
            };
            if !is_project_path(&path) {
                skipped += 1;
                continue;
            }
            match read_capped(entry, &path)? {
                Some(bytes) => {
                    budget.take(file_name, bytes.len())?;
                    files.push((path, bytes));
                }
                None => skipped += 1,
            }
        }
    } else if data.starts_with(&[0x1f, 0x8b]) {
        let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(data));
        let entries = tar.entries().map_err(|e| format!("{file_name} isn't a .tar.gz file: {e}"))?;
        for entry in entries {
            let entry = entry.map_err(|e| format!("{file_name}: {e}"))?;
            if !entry.header().entry_type().is_file() {
                continue;
            }
            let path = match entry.path() {
                Ok(path) => path.to_string_lossy().trim_start_matches("./").to_owned(),
                Err(_) => {
                    skipped += 1;
                    continue;
                }
            };
            if !is_project_path(&path) {
                skipped += 1;
                continue;
            }
            match read_capped(entry, &path)? {
                Some(bytes) => {
                    budget.take(file_name, bytes.len())?;
                    files.push((path, bytes));
                }
                None => skipped += 1,
            }
        }
    } else {
        return Err(format!("{file_name} isn't a .zip or .tar.gz file"));
    }
    Ok((files, skipped))
}

/// The files under folder `root` at their paths relative to it, and how
/// many were left out (over 25 MB, or not plain files). Symbolic links
/// aren't followed, so nothing outside the folder is read.
pub(crate) fn folder(root: &Path) -> Result<(Vec<File>, usize), String> {
    let mut budget = Budget { files: 0, bytes: 0 };
    let name = root.display().to_string();
    let mut files = Vec::new();
    let mut skipped = 0;
    let mut pending = vec![root.to_path_buf()];
    while let Some(dir) = pending.pop() {
        let entries = std::fs::read_dir(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        for entry in entries {
            let entry = entry.map_err(|e| format!("{}: {e}", dir.display()))?;
            let path = entry.path();
            let kind = entry.file_type().map_err(|e| format!("{}: {e}", path.display()))?;
            let base = entry.file_name().to_string_lossy().into_owned();
            if SKIPPED.contains(&base.as_str()) {
                skipped += 1;
                continue;
            }
            if kind.is_dir() {
                pending.push(path);
                continue;
            }
            let rel = path
                .strip_prefix(root)
                .ok()
                .map(|rel| rel.to_string_lossy().replace('\\', "/"));
            let Some(rel) = rel.filter(|rel| kind.is_file() && is_project_path(rel)) else {
                skipped += 1;
                continue;
            };
            let file = std::fs::File::open(&path).map_err(|e| format!("{}: {e}", path.display()))?;
            match read_capped(file, &rel)? {
                Some(bytes) => {
                    budget.take(&name, bytes.len())?;
                    files.push((rel, bytes));
                }
                None => skipped += 1,
            }
        }
    }
    files.sort_by(|a, b| a.0.cmp(&b.0));
    Ok((files, skipped))
}

/// A manifest path as a plain relative one (`./src/lib.typ` → `src/lib.typ`).
fn normalize(path: &str) -> &str {
    path.trim_start_matches("./").trim_start_matches('/')
}

/// Whether `name` is a valid Typst package name (`[a-z0-9][a-z0-9-]*`).
fn is_package_name(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// Plans a package from `files` (a folder's or an unpacked archive's, with
/// `skipped` already left out): the shallowest `typst.toml` is its root,
/// and version control, hidden files and files outside the root stay out.
///
/// # Errors
/// When there's no `typst.toml`, Typst can't read it, or its entrypoint is
/// missing.
pub(crate) fn plan(files: Vec<File>, skipped: usize) -> Result<Planned, String> {
    let total = files.len();
    let kept: Vec<File> = files
        .into_iter()
        .filter(|(path, _)| !path.split('/').any(|part| SKIPPED.contains(&part)))
        .collect();
    let mut skipped = skipped + (total - kept.len());
    let toml = kept
        .iter()
        .filter(|(path, _)| path == "typst.toml" || path.ends_with("/typst.toml"))
        .min_by_key(|(path, _)| path.split('/').count())
        .ok_or("this isn't a Typst package: there's no typst.toml")?;
    let root = toml.0[..toml.0.len() - "typst.toml".len()].to_owned();
    let text = std::str::from_utf8(&toml.1).map_err(|_| "typst.toml isn't UTF-8 text")?;
    let manifest: typst_syntax::package::PackageManifest =
        toml::from_str(text).map_err(|e| format!("typst.toml can't be read: {}", e.message()))?;
    let name = manifest.package.name.to_string();
    if !is_package_name(&name) {
        return Err(format!("the package name \"{name}\" isn't a valid Typst package name"));
    }
    let version = manifest.package.version.to_string();
    let mut inside = Vec::new();
    for (path, bytes) in kept {
        match path.strip_prefix(&root) {
            Some(rel) if !rel.split('/').any(|part| part.starts_with('.')) => inside.push((rel.to_owned(), bytes)),
            _ => skipped += 1,
        }
    }
    let has = |path: &str| inside.iter().any(|(p, _)| p == normalize(path));
    let entrypoint = manifest.package.entrypoint.as_str();
    if !has(entrypoint) {
        return Err(format!("the package's entrypoint {entrypoint} is missing"));
    }
    let thumbnail = manifest
        .template
        .as_ref()
        .and_then(|template| template.thumbnail.as_deref())
        .and_then(|path| inside.iter().find(|(p, _)| p == normalize(path)))
        .map(|(_, bytes)| bytes.clone());
    Ok(Planned {
        spec: format!("@local/{name}:{version}"),
        description: manifest.package.description.map(|d| d.to_string()).unwrap_or_default(),
        is_template: manifest.template.is_some(),
        archive: tar_gz(&inside)?,
        thumbnail,
        skipped,
        name,
        version,
    })
}

/// `files` as a `.tar.gz` archive.
pub(crate) fn tar_gz(files: &[File]) -> Result<Vec<u8>, String> {
    let error = |e: std::io::Error| format!("the package couldn't be packed: {e}");
    let gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
    let mut tar = tar::Builder::new(gz);
    for (path, bytes) in files {
        let mut header = tar::Header::new_gnu();
        header.set_size(bytes.len() as u64);
        header.set_mode(0o644);
        header.set_entry_type(tar::EntryType::Regular);
        tar.append_data(&mut header, path, bytes.as_slice()).map_err(error)?;
    }
    tar.into_inner().map_err(error)?.finish().map_err(error)
}

/// Points a library template's starter `source` at the stored version
/// `spec` (`@local/name:version`): a starter importing `@local/name:<other
/// version>` (a stale one in the template's repository) or
/// `@preview/name:<version>` (written for Typst Universe) would otherwise
/// ask for a package that isn't there. Main's `pinLocalImports`.
pub(crate) fn pin_local_imports(source: &str, spec: &str) -> String {
    let Some(name) = spec.strip_prefix("@local/").and_then(|rest| rest.split_once(':')).map(|(name, _)| name) else {
        return source.to_owned();
    };
    let mut out = String::with_capacity(source.len());
    let mut rest = source;
    while let Some(at) = rest.find(['"', '\'']) {
        let quote = &rest[at..=at];
        let inner = &rest[at + 1..];
        out.push_str(&rest[..=at]);
        let pinned = ["@local/", "@preview/"]
            .iter()
            .filter_map(|namespace| inner.strip_prefix(namespace)?.strip_prefix(name)?.strip_prefix(':'))
            .find_map(|version| {
                let end = version.find(['"', '\''])?;
                let ok = &version[end..=end] == quote && version.starts_with(|c: char| c.is_ascii_digit());
                ok.then(|| inner.len() - version.len() + end)
            });
        match pinned {
            Some(end) => {
                out.push_str(spec);
                rest = &inner[end..];
            }
            None => rest = inner,
        }
    }
    out.push_str(rest);
    out
}

/// Image `bytes` (PNG, JPEG, GIF or WebP) as a PNG `data:` URI; `None` when
/// it isn't an image that can be read.
pub(crate) fn png_data_uri(bytes: &[u8]) -> Option<String> {
    use base64::Engine as _;
    let png = if bytes.starts_with(b"\x89PNG") {
        bytes.to_vec()
    } else {
        let image = image::load_from_memory(bytes).ok()?;
        let mut out = Cursor::new(Vec::new());
        image.write_to(&mut out, image::ImageFormat::Png).ok()?;
        out.into_inner()
    };
    Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)))
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOML: &str = "[package]\nname = \"letter\"\nversion = \"1.2.0\"\nentrypoint = \"lib.typ\"\n\
                        description = \"A letter\"\n\n[template]\npath = \"template\"\n\
                        entrypoint = \"main.typ\"\nthumbnail = \"./thumb.png\"\n";

    fn file(path: &str, text: &str) -> File {
        (path.to_owned(), text.as_bytes().to_vec())
    }

    fn package_files() -> Vec<File> {
        vec![
            file("letter-1.2.0/typst.toml", TOML),
            file("letter-1.2.0/lib.typ", "#let letter(body) = body"),
            file("letter-1.2.0/template/main.typ", "#import \"@preview/letter:1.2.0\": *"),
            file("letter-1.2.0/thumb.png", "png"),
            file("letter-1.2.0/.git/HEAD", "ref"),
            file("letter-1.2.0/.hidden", "x"),
            file("README.md", "outside the root"),
        ]
    }

    #[test]
    fn a_package_should_be_planned_from_its_shallowest_typst_toml() {
        let planned = plan(package_files(), 0).unwrap();
        assert_eq!(
            (planned.spec.as_str(), planned.description.as_str(), planned.is_template, planned.skipped),
            ("@local/letter:1.2.0", "A letter", true, 3)
        );
    }

    #[test]
    fn a_planned_package_should_pack_its_root_s_files_and_keep_its_thumbnail() {
        let planned = plan(package_files(), 0).unwrap();
        let (files, _) = unpack("letter.tar.gz", &planned.archive).unwrap();
        let paths: Vec<&str> = files.iter().map(|(p, _)| p.as_str()).collect();
        assert_eq!(paths, ["typst.toml", "lib.typ", "template/main.typ", "thumb.png"]);
        assert_eq!(planned.thumbnail.as_deref(), Some(&b"png"[..]));
    }

    #[test]
    fn a_packed_package_should_be_importable_by_an_engine() {
        let planned = plan(package_files(), 0).unwrap();
        let mut engine = mycel_world::Engine::new();
        engine.world.add_package_archive(&planned.spec, &planned.archive).unwrap();
        engine.world.set_main("#import \"@local/letter:1.2.0\": letter\n#letter[Hi]");
        let output = engine.compile();
        assert!(output.ok && output.requests.is_empty(), "{:?}", output.diagnostics);
    }

    #[test]
    fn files_without_a_typst_toml_should_not_be_a_package() {
        let error = plan(vec![file("lib.typ", "")], 0).unwrap_err();
        assert!(error.contains("no typst.toml"), "{error}");
    }

    #[test]
    fn a_package_whose_entrypoint_is_missing_should_be_refused() {
        let error = plan(vec![file("typst.toml", TOML)], 0).unwrap_err();
        assert!(error.contains("entrypoint lib.typ is missing"), "{error}");
    }

    #[test]
    fn an_invalid_package_name_should_be_refused() {
        let toml = TOML.replace("\"letter\"", "\"Letter\"");
        let error = plan(vec![file("typst.toml", &toml), file("lib.typ", "")], 0).unwrap_err();
        assert!(error.contains("isn't a valid Typst package name"), "{error}");
    }

    #[test]
    fn a_zip_should_unpack_leaving_out_paths_that_climb() {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        for (path, text) in [("pkg/typst.toml", TOML), ("../evil.typ", "x")] {
            zip.start_file(path, options).unwrap();
            std::io::Write::write_all(&mut zip, text.as_bytes()).unwrap();
        }
        let bytes = zip.finish().unwrap().into_inner();
        let (files, skipped) = unpack("pkg.zip", &bytes).unwrap();
        assert_eq!((files.len(), files[0].0.as_str(), skipped), (1, "pkg/typst.toml", 1));
    }

    #[test]
    fn a_library_starter_should_import_the_stored_version() {
        let source = "#import \"@preview/letter:0.9.0\": *\n#import '@local/letter:1.0.0'\n\
                      #import \"@preview/letterhead:1.0.0\"\n#let s = \"@local/letter:x\"";
        assert_eq!(
            pin_local_imports(source, "@local/letter:1.2.0"),
            "#import \"@local/letter:1.2.0\": *\n#import '@local/letter:1.2.0'\n\
             #import \"@preview/letterhead:1.0.0\"\n#let s = \"@local/letter:x\""
        );
        assert_eq!(pin_local_imports(source, "@preview/letter:1.2.0"), source);
    }

    #[test]
    fn bytes_that_are_no_archive_should_be_refused() {
        assert!(unpack("x.zip", b"plain text").is_err());
    }

    #[test]
    fn a_folder_should_be_read_without_version_control() {
        let root = std::env::temp_dir().join(format!("mycel-package-{}", std::process::id()));
        std::fs::create_dir_all(root.join("src")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::write(root.join("typst.toml"), TOML).unwrap();
        std::fs::write(root.join("src/a.typ"), "a").unwrap();
        std::fs::write(root.join(".git/HEAD"), "ref").unwrap();
        let (files, skipped) = folder(&root).unwrap();
        std::fs::remove_dir_all(&root).unwrap();
        let paths: Vec<&str> = files.iter().map(|(p, _)| p.as_str()).collect();
        assert_eq!((paths, skipped), (vec!["src/a.typ", "typst.toml"], 1));
    }

    #[test]
    fn a_png_thumbnail_should_become_a_png_data_uri_and_junk_none() {
        let mut png = Cursor::new(Vec::new());
        image::RgbaImage::new(1, 1).write_to(&mut png, image::ImageFormat::Png).unwrap();
        assert!(png_data_uri(png.get_ref()).unwrap().starts_with("data:image/png;base64,iVBOR"));
        assert_eq!(png_data_uri(b"junk"), None);
    }
}
