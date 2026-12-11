//! Mycel's font store: the fonts templates name that Typst doesn't ship
//! (Inter, the face of the default template; TeX Gyre Termes, charged-ieee's
//! and the stand-in for Times New Roman; …), as `scripts/fonts.sh` puts it
//! into `fonts/store/` at the repository's root (`fonts/README.md`). Its
//! `index.json` maps each family, lowercase, to its files, or to the family
//! that stands in for it (`"arial": "tex gyre heros"`).
//!
//! The web and desktop apps answer an engine's font request from it (the
//! engine package's `withFontStore`); [`crate::settle`] does the same here,
//! reading the files from disk. The app ships it ([`SHIPPED`], listed by
//! `build.rs`), so the store is looked for in the app's bundled files
//! (`@mycel-native/fonts/store/`), then (a development build) where
//! `scripts/fonts.sh` writes it in this repository, then in `MYCEL_FONT_STORE`.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock, PoisonError};

use nsh_core::element::{AssetFile, AssetKind};
use nsh_core::image::AssetBase;
use serde_json::Value;

/// Where `scripts/fonts.sh` writes the store, from this crate's folder: looked in
/// by development builds only, so a release binary names no build machine's path.
const REPO_STORE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../fonts/store");

/// The store's folder among the app's bundled files: where `nsh package`
/// puts [`SHIPPED`] (`asset:/@<package>/…` is `<bundled files>/@<package>/…`).
const BUNDLED_STORE: &str = concat!("@", env!("CARGO_PKG_NAME"), "/fonts/store");

/// File `uri` of the store, `source` where it was when the crate was built:
/// a plain file, so the engine doesn't take the fonts for the UI's. The path
/// is kept only where `assets!()` keeps it (development builds and the
/// toolchain's description of the app, which `nsh package` copies from).
#[cfg_attr(
    mycel_no_font_store,
    expect(dead_code, reason = "a checkout without the font store (`scripts/fonts.sh` not run) lists no files")
)]
const fn store_file(uri: &'static str, source: &'static str) -> AssetFile {
    AssetFile {
        uri,
        source: if nsh_core::element::DECLARATIONS || cfg!(debug_assertions) { Some(source) } else { None },
        kind: AssetKind::File,
    }
}

/// The store's files the app ships, `index.json` included: empty when the
/// crate was built where `scripts/fonts.sh` never ran (`build.rs`).
pub(crate) const SHIPPED: &[AssetFile] = include!(concat!(env!("OUT_DIR"), "/font_store_assets.rs"));

/// The targets [`SHIPPED`] goes to: those whose bundled files are a folder
/// (`AssetBase::Directory` in nsh's desktop and iOS apps), which [`locate`]
/// notes. Not the web (URLs) nor Android, whose bundled files are inside the
/// APK and read through the view (`NshView.readAsset`), not as plain files.
pub(crate) const SHIPPED_TO: &[nsh_core::platform::Os] = {
    use nsh_core::platform::Os;
    &[Os::Linux, Os::MacOs, Os::Windows, Os::Ios]
};

/// The app's bundled-file folders, once a call that knows them ran.
static ASSET_DIRS: OnceLock<Vec<PathBuf>> = OnceLock::new();

/// Notes where the app's bundled files are (`System::asset_base`): the
/// store is looked for there first. Only the first call counts.
pub(crate) fn locate(asset_base: Option<&AssetBase>) {
    let dirs = match asset_base {
        Some(AssetBase::Directory(dir)) => vec![dir.clone()],
        Some(AssetBase::Directories(dirs)) => dirs.clone(),
        Some(AssetBase::Http(_)) | None => Vec::new(),
    };
    let _ = ASSET_DIRS.set(dirs);
}

/// The store's folder: the first candidate that has an `index.json`.
fn store_dir() -> Option<PathBuf> {
    let repo = cfg!(debug_assertions).then(|| PathBuf::from(REPO_STORE));
    let others = [repo, std::env::var_os("MYCEL_FONT_STORE").map(PathBuf::from)];
    store_dir_in(ASSET_DIRS.get().map_or(&[], Vec::as_slice), others.into_iter().flatten())
}

/// The first of the bundled files' stores (each of `asset_dirs` joined
/// with [`BUNDLED_STORE`]), then `others`, that has an `index.json`.
fn store_dir_in(asset_dirs: &[PathBuf], others: impl IntoIterator<Item = PathBuf>) -> Option<PathBuf> {
    asset_dirs
        .iter()
        .map(|dir| dir.join(BUNDLED_STORE))
        .chain(others)
        .find(|dir| dir.join("index.json").is_file())
}

/// An entry of the store's index.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Entry {
    /// The family's font files, by name.
    Files(Vec<String>),
    /// The family, lowercase, whose faces stand in for this one.
    Alias(String),
}

/// The store's index read from `dir`; an unreadable one is empty (no
/// extra fonts, not an error, as the engine package's `withFontStore`).
fn read_index(dir: &Path) -> HashMap<String, Entry> {
    let Some(Value::Object(map)) = std::fs::read(dir.join("index.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
    else {
        return HashMap::new();
    };
    map.into_iter()
        .filter_map(|(family, entry)| {
            let entry = match entry {
                Value::String(target) => Entry::Alias(target.to_lowercase()),
                Value::Array(files) => Entry::Files(
                    files
                        .iter()
                        .filter_map(|f| f.as_str().map(str::to_owned))
                        .collect(),
                ),
                _ => return None,
            };
            Some((family.to_lowercase(), entry))
        })
        .collect()
}

/// The store and its index, read once found (looked for again while it
/// isn't, as the bundled files' folder may be learned later).
fn store() -> Option<&'static (PathBuf, HashMap<String, Entry>)> {
    static STORE: OnceLock<(PathBuf, HashMap<String, Entry>)> = OnceLock::new();
    if let Some(found) = STORE.get() {
        return Some(found);
    }
    let dir = store_dir()?;
    let index = read_index(&dir);
    log::info!("font store {} has {} families", dir.display(), index.len());
    Some(STORE.get_or_init(|| (dir, index)))
}

/// What the store gives for a requested family.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Fonts {
    /// The font files to add to the engine, each the file's bytes.
    pub files: Vec<Vec<u8>>,
    /// The family (lowercase) to alias the requested one to, once the files
    /// are added: `None` when they are the requested family's own.
    pub alias: Option<String>,
}

/// The fonts for `family` (any case) in the store at `dir` with `index`:
/// its own files, or those of the family standing in for it. `None` when
/// the store has neither. A file's name never leaves the store's folder.
fn fonts_in(dir: &Path, index: &HashMap<String, Entry>, family: &str) -> Option<Fonts> {
    let (files, alias) = match index.get(&family.to_lowercase())? {
        Entry::Files(files) => (files, None),
        Entry::Alias(target) => match index.get(target)? {
            Entry::Files(files) => (files, Some(target.clone())),
            // An alias of an alias isn't followed.
            Entry::Alias(_) => return None,
        },
    };
    let files: Vec<Vec<u8>> = files
        .iter()
        .filter(|name| Path::new(name).file_name().is_some_and(|f| f == name.as_str()))
        .filter_map(|name| match std::fs::read(dir.join(name)) {
            Ok(bytes) => Some(bytes),
            Err(error) => {
                log::warn!("font store file {name}: {error}");
                None
            }
        })
        .collect();
    (!files.is_empty()).then_some(Fonts { files, alias })
}

/// The fonts the store has for `family`, read from disk once per run and
/// family (an engine asks for a family once; other engines ask again).
pub(crate) fn fonts(family: &str) -> Option<std::sync::Arc<Fonts>> {
    static READ: OnceLock<Mutex<HashMap<String, Option<std::sync::Arc<Fonts>>>>> = OnceLock::new();
    let (dir, index) = store()?;
    let key = family.to_lowercase();
    let mut read = READ
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    read.entry(key)
        .or_insert_with(|| fonts_in(dir, index, family).map(std::sync::Arc::new))
        .clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A store in a fresh folder with `index` and files `files` (name, bytes).
    fn store_with(name: &str, index: &str, files: &[(&str, &[u8])]) -> PathBuf {
        // A folder of its own around the store, which the escape test writes beside it.
        let around = std::env::temp_dir().join(format!("mycel-native-fontstore-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&around);
        let dir = around.join("store");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("index.json"), index).unwrap();
        for (file, bytes) in files {
            std::fs::write(dir.join(file), bytes).unwrap();
        }
        dir
    }

    const INDEX: &str = r#"{ "Inter": ["inter.otf", "inter-bold.otf"], "tex gyre termes": ["termes.otf"],
        "times new roman": "TeX Gyre Termes", "loop": "times new roman", "escape": ["../secret.otf"], "odd": 1 }"#;

    #[test]
    fn a_family_should_get_its_own_files_in_any_case() {
        let dir = store_with("own", INDEX, &[("inter.otf", b"a"), ("inter-bold.otf", b"b")]);
        let fonts = fonts_in(&dir, &read_index(&dir), "INTER").unwrap();
        assert_eq!(fonts, Fonts { files: vec![b"a".to_vec(), b"b".to_vec()], alias: None });
    }

    #[test]
    fn an_aliased_family_should_get_its_stand_in_s_files_and_the_alias() {
        let dir = store_with("alias", INDEX, &[("termes.otf", b"t")]);
        let fonts = fonts_in(&dir, &read_index(&dir), "Times New Roman").unwrap();
        assert_eq!(fonts, Fonts { files: vec![b"t".to_vec()], alias: Some("tex gyre termes".into()) });
    }

    #[test]
    fn an_unknown_family_an_alias_of_an_alias_or_a_missing_file_should_give_nothing() {
        let dir = store_with("none", INDEX, &[]);
        let index = read_index(&dir);
        assert_eq!(fonts_in(&dir, &index, "comic sans"), None);
        assert_eq!(fonts_in(&dir, &index, "loop"), None);
        assert_eq!(fonts_in(&dir, &index, "inter"), None);
        assert_eq!(fonts_in(&dir, &index, "odd"), None);
    }

    #[test]
    fn a_file_name_should_never_leave_the_store() {
        let dir = store_with("escape", INDEX, &[]);
        std::fs::write(dir.parent().unwrap().join("secret.otf"), b"s").unwrap();
        assert_eq!(fonts_in(&dir, &read_index(&dir), "escape"), None);
    }

    #[test]
    fn the_store_among_the_bundled_files_should_be_found_before_the_others() {
        // `nsh package` puts the shipped store at `<bundled files>/@mycel-native/fonts/store/`.
        let assets = std::env::temp_dir().join(format!("mycel-native-fontstore-bundled-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&assets);
        let bundled = assets.join("@mycel-native").join("fonts").join("store");
        std::fs::create_dir_all(&bundled).unwrap();
        std::fs::write(bundled.join("index.json"), "{}").unwrap();
        let other = store_with("other", "{}", &[]);
        assert_eq!(store_dir_in(std::slice::from_ref(&assets), [other.clone()]), Some(bundled));
        assert_eq!(store_dir_in(&[], [other.clone()]), Some(other));
        assert_eq!(store_dir_in(&[assets.join("nothing-here")], []), None);
    }

    #[test]
    fn the_shipped_store_should_be_plain_files_in_the_bundled_store_folder() {
        let prefix = format!("asset:/{BUNDLED_STORE}/");
        // As `store_file`: a release build that doesn't describe the assets keeps no source path.
        let has_sources = nsh_core::element::DECLARATIONS || cfg!(debug_assertions);
        for file in SHIPPED {
            assert_eq!(file.kind, AssetKind::File, "{}", file.uri);
            assert!(file.uri.starts_with(&prefix), "{}", file.uri);
            match file.source {
                Some(source) => assert!(has_sources && Path::new(source).is_file(), "{}", file.uri),
                None => assert!(!has_sources, "{}", file.uri),
            }
        }
    }

    #[test]
    fn the_shipped_store_should_have_its_index_when_the_repository_has_the_store() {
        let has_store = Path::new(REPO_STORE).join("index.json").is_file();
        let shipped_index = SHIPPED.iter().any(|file| file.uri.ends_with("/fonts/store/index.json"));
        assert_eq!(shipped_index, has_store);
    }

    #[test]
    fn an_unreadable_index_should_be_empty() {
        let dir = store_with("broken", "not json", &[]);
        assert!(read_index(&dir).is_empty());
    }
}
