//! Lists Mycel's font store (`fonts/store` at the repository's root, made by
//! `scripts/fonts.sh`) as files the app ships: `fontstore.rs` registers the list, and `nsh
//! package` copies each file to the bundled files' `@mycel-native/fonts/store/`.
//!
//! The store isn't `assets!()`: that marks `.otf`/`.ttf` files as fonts, which
//! the engine reads and registers for the UI before the first frame (117 files,
//! 37 MB). These are only for Typst, read when a document asks for a family.
//!
//! Without the store (a checkout that never ran `scripts/fonts.sh`) the list is
//! empty and the app answers font requests from `MYCEL_FONT_STORE` or not at
//! all. `MYCEL_REQUIRE_FONT_STORE=1` (the release workflow) makes that an error.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};

fn main() {
    println!("cargo::rerun-if-env-changed=MYCEL_REQUIRE_FONT_STORE");
    let manifest = PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").expect("cargo sets CARGO_MANIFEST_DIR"));
    let store = manifest.join("../../../../fonts/store");
    // Rerun when `scripts/fonts.sh` makes or changes it. Cargo takes a missing path as changed on every
    // build, so where there is no store yet the nearest folder above it that exists is watched.
    match store.ancestors().find(|dir| dir.exists()) {
        // The folder's own entries are watched with it, `index.json` among them.
        Some(dir) if dir == store => println!("cargo::rerun-if-changed={}", store.display()),
        Some(dir) => println!("cargo::rerun-if-changed={}", dir.display()),
        None => {}
    }
    let required = std::env::var_os("MYCEL_REQUIRE_FONT_STORE").is_some_and(|v| !v.is_empty() && v != "0");
    let files = match store_files(&store) {
        Ok(files) => files,
        Err(reason) if required => panic!(
            "MYCEL_REQUIRE_FONT_STORE is set but the font store can't be shipped: {reason} (run `scripts/fonts.sh` at the repository's root)"
        ),
        Err(_) => Vec::new(),
    };
    // Without a store nothing calls `fontstore.rs`'s `store_file`: say so, so the lint expects it.
    println!("cargo::rustc-check-cfg=cfg(mycel_no_font_store)");
    if files.is_empty() {
        println!("cargo::rustc-cfg=mycel_no_font_store");
    }
    let package = std::env::var("CARGO_PKG_NAME").expect("cargo sets CARGO_PKG_NAME");
    let mut code = String::from("&[\n");
    for (name, source) in &files {
        let uri = format!("asset:/@{package}/fonts/store/{name}");
        writeln!(code, "    store_file({uri:?}, {source:?}),").expect("writing to a String");
    }
    code.push(']');
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("cargo sets OUT_DIR")).join("font_store_assets.rs");
    std::fs::write(&out, code).unwrap_or_else(|e| panic!("{}: {e}", out.display()));
}

/// The store's files (name, absolute path), `index.json` included, in name
/// order; why not when it has no index or can't be read.
fn store_files(store: &Path) -> Result<Vec<(String, String)>, String> {
    if !store.join("index.json").is_file() {
        return Err(format!("{} has no index.json", store.display()));
    }
    let store = store.canonicalize().map_err(|e| format!("{}: {e}", store.display()))?;
    let mut files = Vec::new();
    for entry in std::fs::read_dir(&store).map_err(|e| format!("{}: {e}", store.display()))? {
        let entry = entry.map_err(|e| format!("{}: {e}", store.display()))?;
        let name = entry.file_name().into_string().map_err(|name| format!("{name:?} isn't UTF-8"))?;
        if name.starts_with('.') || !entry.file_type().map_err(|e| format!("{name}: {e}"))?.is_file() {
            continue;
        }
        let path = entry.path().into_os_string().into_string().map_err(|path| format!("{path:?} isn't UTF-8"))?;
        files.push((name, path));
    }
    files.sort();
    Ok(files)
}
