//! Mycel's Rust for the NSH app, imported from `mycel-native`: the Typst
//! engine (`mycel-world`) and the block model (`mycel-doc-model`), as the
//! Tauri app's `engine.rs` gives them to the web view.
//!
//! Engines are numbered by the app, one per open document, and made on
//! first use. Each compile runs on a blocking thread, so typing never waits
//! for Typst.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

mod bundle;
mod editor_doc;
mod files;
mod pages;
mod plugins;
#[cfg(test)]
mod parity;
mod preview;
mod settle;
mod store;
mod workspace;
mod ydoc;

use mycel_world::{Engine, Severity};
use nsh_core::prelude::*;

#[native_module("mycel-native")]
fn native(registry: &mut Registry) {
    registry
        .module::<Typst>()
        .module::<Samples>()
        .module::<files::Files>()
        .module::<workspace::Pages>();
}

/// The fonts installed on this machine, scanned once per run.
fn system_fonts() -> &'static [mycel_world::FontFile] {
    static FONTS: OnceLock<Vec<mycel_world::FontFile>> = OnceLock::new();
    FONTS.get_or_init(mycel_world::system_fonts)
}

type Shared = Arc<Mutex<Engine>>;

/// Engine `id`, made on first use.
fn engine(id: u32) -> Shared {
    static ENGINES: OnceLock<Mutex<HashMap<u32, Shared>>> = OnceLock::new();
    let mut engines = ENGINES
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    Arc::clone(engines.entry(id).or_insert_with(|| {
        let mut engine = Engine::new();
        engine.world.add_font_files(system_fonts());
        // Pages are drawn as PNGs (`pages`): no SVG for a page that stayed.
        engine.set_reuse_pages(true);
        Arc::new(Mutex::new(engine))
    }))
}

/// A compiler error or warning.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Problem {
    /// Whether it is an error (else a warning).
    pub error: bool,
    /// The message, with the compiler's hints after it.
    pub message: String,
    /// The file it is in (`/main.typ`), when known.
    pub file: Option<String>,
    /// Its start in that file, a byte offset, when known.
    pub start: Option<u32>,
    /// Its end in that file, a byte offset, when known.
    pub end: Option<u32>,
}

/// What a compile made.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Compiled {
    /// Whether a document was made; when not, keep showing the last pages.
    pub ok: bool,
    /// Each page as a PNG `data:` URI, for `<Image src>`.
    pub pages: Vec<String>,
    /// Errors and warnings.
    pub problems: Vec<Problem>,
    /// The hosts a `request()` of the document was refused: not allowed in
    /// this workspace.
    pub blocked: Vec<String>,
}

/// The Typst engine and Mycel's block model.
#[module]
pub struct Typst;

#[module]
impl Typst {
    /// Compiles page `source` in engine `engine` (made on first use, one per
    /// open document), inside the preview's main file: the default template
    /// unless the page has its own, and task items as checkboxes. The pages
    /// are drawn `width` pixels wide, as wide as they show on the screen.
    pub async fn compile(engine_id: u32, source: String, width: u32) -> Result<Compiled, String> {
        let engine = engine(engine_id);
        {
            let engine = Arc::clone(&engine);
            blocking(move || {
                let main = preview::main(&mycel_doc_model::from_typst(&source));
                let mut engine = engine.lock().unwrap_or_else(PoisonError::into_inner);
                engine.world.set_main(&main);
                engine
                    .world
                    .set_file(preview::DOC_PATH, source.into_bytes())
            })
            .await
            .map_err(|e| format!("the compile failed: {e}"))?
            .map_err(|e| e.to_string())?;
        }
        let settle::Settled {
            output,
            blocked,
            failures,
        } = settle::compile(&engine).await?;
        let pages = if output.ok {
            let keys = output.page_keys.clone();
            let engine = Arc::clone(&engine);
            blocking(move || {
                let engine = engine.lock().unwrap_or_else(PoisonError::into_inner);
                let document = engine.document().ok_or("no document was compiled")?;
                pages::draw(engine_id, document, &keys, width)
            })
            .await
            .map_err(|e| format!("the pages couldn't be drawn: {e}"))??
        } else {
            Vec::new()
        };
        Ok(Compiled {
            ok: output.ok,
            pages,
            problems: output
                .diagnostics
                .into_iter()
                .map(|d| {
                    let mut message = d.message;
                    for hint in d.hints {
                        message.push_str("\nhint: ");
                        message.push_str(&hint);
                    }
                    Problem {
                        error: d.severity == Severity::Error,
                        message,
                        file: d.file,
                        start: d.range.map(|r| r.0 as u32),
                        end: d.range.map(|r| r.1 as u32),
                    }
                })
                .chain(failures.into_iter().map(|message| Problem {
                    error: true,
                    message,
                    ..Problem::default()
                }))
                .collect(),
            blocked,
        })
    }

    /// The blocks of Typst `source`, as the editor's document JSON
    /// (ProseMirror's, with Mycel's schema).
    pub fn to_blocks(source: String) -> Result<String, String> {
        let mut doc = mycel_doc_model::from_typst(&source);
        editor_doc::to_editor(&mut doc);
        serde_json::to_string(&doc).map_err(|e| e.to_string())
    }

    /// The Typst source of `blocks`, the editor's document JSON.
    pub fn to_typst(blocks: String) -> Result<String, String> {
        let mut doc: mycel_doc_model::Node =
            serde_json::from_str(&blocks).map_err(|e| e.to_string())?;
        editor_doc::from_editor(&mut doc);
        mycel_doc_model::to_typst(&doc)
            .map(|s| s.source)
            .map_err(|e| e.to_string())
    }
}

/// The documents Mycel ships: the starter page and the samples.
#[module]
pub struct Samples;

#[module]
impl Samples {
    /// The names of the documents, the starter first.
    pub fn names() -> Vec<String> {
        SAMPLES.iter().map(|(name, _)| (*name).to_owned()).collect()
    }

    /// Document `name`'s Typst source.
    pub fn source(name: String) -> Result<String, String> {
        SAMPLES
            .iter()
            .find(|(n, _)| *n == name)
            .map(|(_, source)| (*source).to_owned())
            .ok_or_else(|| format!("no sample named {name}"))
    }
}

/// The web app's documents, the same files.
const SAMPLES: &[(&str, &str)] = &[
    ("sample.typ", include_str!("../../../../web/src/sample.typ")),
    (
        "sample-ieee.typ",
        include_str!("../../../../web/src/sample-ieee.typ"),
    ),
    (
        "default-template.typ",
        include_str!("../../../../web/src/default-template.typ"),
    ),
    (
        "preview-checkboxes.typ",
        include_str!("../../../../web/src/preview-checkboxes.typ"),
    ),
];
