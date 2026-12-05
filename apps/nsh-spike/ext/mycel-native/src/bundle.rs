//! `.mycel` files: a page as one file, like a `.docx`. The web app's
//! `exportBundle` and `unpackBundle` (`apps/web/src/utils/projectFiles.ts`)
//! in Rust, so each app opens the other's files.
//!
//! A `.mycel` file is a zip of
//!
//! - `main.typ`, the page;
//! - the page's files at their paths (images, chapters, a bibliography);
//! - every package the document uses, under
//!   `packages/<namespace>/<name>/<version>/` (so `typst compile
//!   --package-path packages main.typ` works offline after unzipping, and
//!   `mycel-world` reads them from there before any other source);
//! - `mycel.json`, the manifest;
//! - `.mycel/`, Mycel's own folder (a thumbnail of page 1), never the
//!   document's files, in either direction.

use std::collections::HashSet;
use std::io::{Cursor, Read as _, Write as _};

use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

/// The manifest at the top of a `.mycel` file.
pub(crate) const MANIFEST: &str = "mycel.json";
/// A `.mycel` file's own folder: Mycel's data about the file.
const OWN_DIR: &str = ".mycel/";
/// Where a `.mycel` file keeps its preview image (a PNG of page 1).
pub(crate) const THUMBNAIL: &str = ".mycel/thumbnail.png";
/// The thumbnail's width in pixels (the web app's); its height follows the page.
pub(crate) const THUMBNAIL_WIDTH: u32 = 512;
/// The page's file in a `.mycel` this app writes.
const MAIN: &str = "main.typ";
/// Files bigger than this aren't kept with a page (the web app's limit).
const MAX_FILE_BYTES: u64 = 25 * 1024 * 1024;
/// Unpacking stops beyond this many bytes in all (zip bombs).
const MAX_TOTAL_BYTES: u64 = 200 * 1024 * 1024;

/// A file of a page: its path in the page's folder, and its bytes.
pub(crate) type File = (String, Vec<u8>);

/// What a `.mycel` file holds, ready to become a document.
#[derive(Debug, PartialEq)]
pub(crate) struct Bundle {
    pub title: String,
    pub source: String,
    /// The page's other files, bundled packages included (under `packages/`).
    pub files: Vec<File>,
}

/// A package to bundle, with its files relative to its own folder.
pub(crate) struct Package {
    pub spec: String,
    pub files: Vec<File>,
}

#[derive(Serialize)]
struct ManifestOut<'a> {
    format: &'a str,
    version: u32,
    main: &'a str,
    title: &'a str,
    packages: Vec<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    thumbnail: Option<&'a str>,
}

#[derive(Deserialize, Default)]
struct ManifestIn {
    main: Option<String>,
    title: Option<String>,
}

/// Whether `path` may be a file of a page: relative, with `/` separators and
/// no empty, `.` or `..` parts (the web app's `isProjectPath`).
pub(crate) fn is_project_path(path: &str) -> bool {
    !path.is_empty()
        && !path.starts_with('/')
        && !path.contains('\\')
        && path
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..")
}

/// `@preview/charged-ieee:0.1.4` → `packages/preview/charged-ieee/0.1.4`.
pub(crate) fn package_dir(spec: &str) -> Option<String> {
    let word = |s: &str, extra: &str| {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_alphanumeric() || c == '_' || c == '-' || extra.contains(c))
    };
    let (namespace, rest) = spec.strip_prefix('@')?.split_once('/')?;
    let (name, version) = rest.split_once(':')?;
    (word(namespace, "") && word(name, "") && word(version, ".+"))
        .then(|| format!("packages/{namespace}/{name}/{version}"))
}

/// The contents of `.mycel` file `bytes`, named `file_name`: its main source
/// (the manifest's `main`, else `main.typ`), its title (the manifest's, else
/// the file's name) and its other files.
pub(crate) fn unpack(file_name: &str, bytes: &[u8]) -> Result<Bundle, String> {
    let mut zip = ZipArchive::new(Cursor::new(bytes))
        .map_err(|e| format!("{file_name} isn't a .mycel file: {e}"))?;
    let mut entries: Vec<File> = Vec::new();
    let mut total = 0u64;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|e| format!("{file_name}: {e}"))?;
        // A name that isn't valid UTF-8 can't be a path of a page.
        let Ok(name) = entry.name().map(|n| n.into_owned()) else {
            continue;
        };
        if entry.is_dir() || !is_project_path(&name) || entry.size() > MAX_FILE_BYTES {
            continue;
        }
        total += entry.size();
        if total > MAX_TOTAL_BYTES {
            return Err(format!(
                "{file_name} holds more than {} MB",
                MAX_TOTAL_BYTES / 1024 / 1024
            ));
        }
        let mut data = Vec::with_capacity(entry.size() as usize);
        // `size` is what the entry claims: never read past the limit.
        (&mut entry)
            .take(MAX_FILE_BYTES + 1)
            .read_to_end(&mut data)
            .map_err(|e| format!("{file_name}: {name}: {e}"))?;
        if data.len() as u64 > MAX_FILE_BYTES {
            continue;
        }
        entries.push((name, data));
    }
    let find = |name: &str| entries.iter().find(|(n, _)| n == name).map(|(_, d)| d);
    // A broken manifest: the defaults.
    let manifest: ManifestIn = find(MANIFEST)
        .and_then(|raw| serde_json::from_slice(raw).ok())
        .unwrap_or_default();
    let main = manifest
        .main
        .filter(|m| find(m).is_some())
        .unwrap_or_else(|| MAIN.to_owned());
    let source = match find(&main) {
        Some(raw) => String::from_utf8(raw.clone())
            .map_err(|_| format!("{file_name}: {main} isn't UTF-8 text"))?,
        None => String::new(),
    };
    let title = manifest
        .title
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| stem(file_name).to_owned());
    let files = entries
        .into_iter()
        .filter(|(name, _)| *name != main && name != MANIFEST && !name.starts_with(OWN_DIR))
        .collect();
    Ok(Bundle {
        title,
        source,
        files,
    })
}

/// Page `source` titled `title` as a `.mycel` file: `main.typ`, `files` at
/// their paths, `packages` the files don't carry already, `thumbnail` (a
/// PNG of page 1) and the manifest.
pub(crate) fn pack(
    title: &str,
    source: &str,
    files: &[File],
    packages: &[Package],
    thumbnail: Option<&[u8]>,
) -> Result<Vec<u8>, String> {
    let error = |e: zip::result::ZipError| format!("the .mycel file couldn't be written: {e}");
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let mut written: HashSet<String> = HashSet::new();
    let mut add = |zip: &mut ZipWriter<Cursor<Vec<u8>>>,
                   name: &str,
                   data: &[u8],
                   options|
     -> Result<(), String> {
        if !written.insert(name.to_owned()) {
            return Ok(());
        }
        zip.start_file(name, options).map_err(error)?;
        zip.write_all(data)
            .map_err(|e| format!("the .mycel file couldn't be written: {e}"))
    };
    add(&mut zip, MAIN, source.as_bytes(), deflated)?;
    for (path, data) in files {
        if path != MAIN && path != MANIFEST && !path.starts_with(OWN_DIR) && is_project_path(path) {
            add(&mut zip, path, data, deflated)?;
        }
    }
    let mut specs = Vec::new();
    for package in packages {
        let Some(dir) = package_dir(&package.spec) else {
            continue;
        };
        specs.push(package.spec.as_str());
        let prefix = format!("{dir}/");
        // The page carries this package already (opened from a .mycel file).
        if files.iter().any(|(path, _)| path.starts_with(&prefix)) {
            continue;
        }
        for (path, data) in &package.files {
            add(&mut zip, &format!("{prefix}{path}"), data, deflated)?;
        }
    }
    // Stored, not deflated: a PNG barely shrinks, and readers (file
    // managers' thumbnailers) then need no inflate.
    if let Some(png) = thumbnail {
        add(
            &mut zip,
            THUMBNAIL,
            png,
            SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
        )?;
    }
    let manifest = ManifestOut {
        format: "mycel",
        version: 1,
        main: MAIN,
        title,
        packages: specs,
        thumbnail: thumbnail.map(|_| THUMBNAIL),
    };
    let mut json = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
    json.push('\n');
    add(&mut zip, MANIFEST, json.as_bytes(), deflated)?;
    Ok(zip.finish().map_err(error)?.into_inner())
}

/// `name` without its folder and its extension.
fn stem(name: &str) -> &str {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    base.rsplit_once('.').map_or(base, |(stem, _)| stem)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str, data: &str) -> File {
        (path.to_owned(), data.as_bytes().to_vec())
    }

    #[test]
    fn a_page_goes_through_a_mycel_file_unchanged() {
        let files = [file("pic.svg", "<svg/>"), file("ch/one.typ", "= One")];
        let bytes = pack(
            "Notes",
            "= Hi\n#include \"ch/one.typ\"",
            &files,
            &[],
            Some(b"PNG"),
        )
        .unwrap();
        let bundle = unpack("whatever.mycel", &bytes).unwrap();
        assert_eq!(bundle.title, "Notes");
        assert_eq!(bundle.source, "= Hi\n#include \"ch/one.typ\"");
        // The manifest and the thumbnail are the file's, not the page's.
        assert_eq!(bundle.files, files);
    }

    #[test]
    fn the_packages_a_page_uses_go_along_once() {
        let package = Package {
            spec: "@preview/cetz:0.4.0".to_owned(),
            files: vec![file("typst.toml", "[package]"), file("src/lib.typ", "")],
        };
        let bytes = pack("T", "", &[], std::slice::from_ref(&package), None).unwrap();
        let bundle = unpack("t.mycel", &bytes).unwrap();
        assert_eq!(
            bundle
                .files
                .iter()
                .map(|(p, _)| p.as_str())
                .collect::<Vec<_>>(),
            [
                "packages/preview/cetz/0.4.0/typst.toml",
                "packages/preview/cetz/0.4.0/src/lib.typ"
            ]
        );
        // Packed again with the files it carries: not repeated.
        let again = pack("T", "", &bundle.files, &[package], None).unwrap();
        assert_eq!(unpack("t.mycel", &again).unwrap().files.len(), 2);
        let manifest: serde_json::Value = {
            let mut zip = ZipArchive::new(Cursor::new(&again)).unwrap();
            serde_json::from_reader(zip.by_name(MANIFEST).unwrap()).unwrap()
        };
        assert_eq!(
            manifest["packages"],
            serde_json::json!(["@preview/cetz:0.4.0"])
        );
    }

    #[test]
    fn the_thumbnail_is_stored_uncompressed() {
        let bytes = pack("T", "", &[], &[], Some(&[7; 100])).unwrap();
        let mut zip = ZipArchive::new(Cursor::new(&bytes)).unwrap();
        assert_eq!(
            zip.by_name(THUMBNAIL).unwrap().compression(),
            CompressionMethod::Stored
        );
    }

    #[test]
    fn a_file_without_a_manifest_uses_main_typ_and_its_name() {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("main.typ", SimpleFileOptions::default())
            .unwrap();
        zip.write_all(b"= Plain").unwrap();
        zip.start_file("../escape.txt", SimpleFileOptions::default())
            .unwrap();
        let bytes = zip.finish().unwrap().into_inner();
        let bundle = unpack("/home/u/Report 2.mycel", &bytes).unwrap();
        assert_eq!(bundle.title, "Report 2");
        assert_eq!(bundle.source, "= Plain");
        assert!(bundle.files.is_empty(), "paths that climb out are dropped");
    }

    #[test]
    fn package_dirs_follow_typst_s_layout() {
        assert_eq!(
            package_dir("@preview/charged-ieee:0.1.4").as_deref(),
            Some("packages/preview/charged-ieee/0.1.4")
        );
        assert_eq!(package_dir("@preview/x:1.0.0/../y"), None);
        assert_eq!(package_dir("cetz"), None);
    }
}
