//! Mycel's Rust for the NSH app, imported from `mycel-native`: the Typst
//! engine (`mycel-world`) and the block model (`mycel-doc-model`), as the
//! Tauri app's `engine.rs` gives them to the web view.
//!
//! Engines are numbered by the app, one per open document, and made on
//! first use. Each compile runs on a blocking thread, so typing never waits
//! for Typst.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::Instant;

mod bundle;
mod crops;
mod details;
mod device;
mod editor_doc;
mod files;
mod fontstore;
mod highlight;
mod inspect;
mod library;
mod package;
mod links;
mod names;
mod pages;
mod plugins;
mod project;
#[cfg(test)]
mod parity;
mod preview;
mod schema;
mod settle;
mod store;
mod sync;
mod sync_assets;
mod sync_store;
mod thumbnail;
mod upgrade;
mod workspace;
mod workspaces;
mod ydoc;

use mycel_world::{Engine, Severity};
use nsh_core::prelude::*;

#[native_module("mycel-native")]
fn native(registry: &mut Registry) {
    // NSH's generated `main` builds this set before it starts the platform:
    // `Mycel --thumbnail <in> <out>` does its work and exits here, with no
    // window and without reaching a running Mycel.
    thumbnail::run_if_asked();
    registry
        .assets_for(fontstore::SHIPPED_TO, fontstore::SHIPPED)
        .module::<Typst>()
        .module::<Samples>()
        .module::<files::Files>()
        .module::<workspace::Pages>()
        .module::<library::Library>()
        .module::<workspaces::Workspaces>()
        .module::<sync::Sync>()
        .module::<project::Projects>();
}

/// The fonts installed on this machine, scanned once per run.
fn system_fonts() -> &'static [mycel_world::FontFile] {
    static FONTS: OnceLock<Vec<mycel_world::FontFile>> = OnceLock::new();
    FONTS.get_or_init(mycel_world::system_fonts)
}

type Shared = Arc<Mutex<Engine>>;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // Plain maps and engines: a panic elsewhere leaves nothing half-done.
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The engines made so far, by id.
fn engines() -> &'static Mutex<HashMap<u32, Shared>> {
    static ENGINES: OnceLock<Mutex<HashMap<u32, Shared>>> = OnceLock::new();
    ENGINES.get_or_init(Default::default)
}

/// What each engine's last compile knew besides its pages, by engine.
fn compile_details() -> &'static Mutex<HashMap<u32, CompileDetails>> {
    static DETAILS: OnceLock<Mutex<HashMap<u32, CompileDetails>>> = OnceLock::new();
    DETAILS.get_or_init(Default::default)
}

/// A new engine: the system's fonts and the open library's.
fn new_engine() -> Engine {
    let mut engine = Engine::new();
    engine.world.add_font_files(system_fonts());
    for font in library::engine_fonts() {
        engine.world.add_font(font);
    }
    // The page `current-page()` gives, as the web app's engine host sets it.
    engine
        .world
        .set_context("page.json", br#"{"title":"Mycel demo"}"#.to_vec());
    // A package's functions may be asked for before the first compile, and
    // importing one whose parameter defaults to `datetime.today()` fails
    // without a date.
    set_today(&mut engine);
    // Pages are drawn as PNGs (`pages`): no SVG for a page that stayed.
    engine.set_reuse_pages(true);
    engine
}

/// Gives `engine` today's date ([`details::today`]) for `datetime.today()`.
fn set_today(engine: &mut Engine) {
    let (year, month, day) = details::today();
    engine.world.set_today(year, month, day);
}

/// Engine `id`, made on first use.
fn engine(id: u32) -> Shared {
    Arc::clone(
        lock(engines())
            .entry(id)
            .or_insert_with(|| Arc::new(Mutex::new(new_engine()))),
    )
}

/// Starts every engine made so far afresh, keeping its id: the fonts of a
/// workspace's library left behind go (Typst can't unload a font), with
/// what the engine was given (its files, its page), which the next open and
/// compile give again. Each waits for its engine's compile to end.
fn renew_engines() {
    let all: Vec<(u32, Shared)> = lock(engines())
        .iter()
        .map(|(id, engine)| (*id, Arc::clone(engine)))
        .collect();
    for (id, engine) in all {
        renew_engine(id, &engine);
    }
}

/// Starts engine `id` (`engine`) afresh, as [`renew_engines`] does.
fn renew_engine(id: u32, engine: &Shared) {
    *lock(engine) = new_engine();
    files::forget_engine(id);
    pages::forget(id);
    lock(compile_details()).remove(&id);
}

/// Runs `f` on every engine made so far, one at a time (each waits for its
/// engine's compile to end).
fn each_engine(f: impl Fn(&mut Engine)) {
    let all: Vec<Shared> = lock(engines()).values().cloned().collect();
    for engine in all {
        f(&mut lock(&engine));
    }
}

/// Runs `f` with engine `engine_id` locked, on a blocking thread: a compile
/// may hold the lock, and the UI's thread must not wait for it.
/// [`Typst::preview_main`] on `engine`: its main file's text, or an error
/// while it has none (no compile yet).
fn last_main(engine: &Engine) -> Result<String, String> {
    match engine.world.main_text() {
        "" => Err("the page hasn't been compiled yet".to_owned()),
        text => Ok(text.to_owned()),
    }
}

async fn with_engine<T: Send + 'static>(
    engine_id: u32,
    f: impl FnOnce(&mut Engine) -> T + Send + 'static,
) -> Result<T, String> {
    let engine = engine(engine_id);
    blocking(move || f(&mut lock(&engine)))
        .await
        .map_err(|e| format!("the engine stopped: {e}"))
}

/// The engine [`Typst::font_faces`] reads fonts from when no page has made
/// one yet.
const FONT_ENGINE: u32 = u32::MAX;

/// The files of `world`'s faces of family `family` (any case), each once.
fn font_files(world: &mycel_world::MycelWorld, family: &str) -> Vec<Vec<u8>> {
    use sha2::Digest as _;
    use typst_library::World as _;
    let family = family.to_lowercase();
    let mut seen = std::collections::HashSet::new();
    world
        .book()
        .select_family(&family)
        .collect::<Vec<_>>()
        .into_iter()
        .filter_map(|index| world.font(index))
        .map(|font| font.data().to_vec())
        .filter(|data| seen.insert(sha2::Sha256::digest(data)))
        .collect()
}

/// Byte ranges as the engine takes them: each `[start, end]`.
fn byte_ranges(ranges: &[Vec<u32>]) -> Result<Vec<(usize, usize)>, String> {
    ranges
        .iter()
        .map(|range| match range.as_slice() {
            [start, end] if start <= end => Ok((*start as usize, *end as usize)),
            _ => Err(format!("a range is [start, end], got {range:?}")),
        })
        .collect()
}

/// A page's size in points.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PageSize {
    pub width: f64,
    pub height: f64,
}

/// What a compile knew besides its pages (the web app's "rendered" message).
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct CompileDetails {
    /// Each shown page's size in points: the last successful compile's, in
    /// `Compiled.pages`' order (a failed compile keeps those pages).
    pub page_sizes: Vec<PageSize>,
    /// A key per shown page that changes with its content.
    pub page_keys: Vec<String>,
    /// The page's files this compile read, relative to the page
    /// (`assets/photo.png`), the page itself left out.
    pub files_read: Vec<String>,
    /// The page's `.typ` files it includes, in reading order (depth first,
    /// each once), relative to the page.
    pub includes: Vec<String>,
    /// What the compile gave up fetching: package specs, `font …`, URLs.
    pub unresolved: Vec<String>,
    /// How long the compile took, settling included, in milliseconds.
    pub millis: f64,
}

/// A block's place in the Typst its document serialized to.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct SourceSpan {
    /// Child indices from the document's root to the block.
    pub path: Vec<u32>,
    /// The block's `id` attribute, when the editor gave it one.
    pub id: Option<String>,
    /// Its first byte in the source.
    pub start: u32,
    /// The byte after its last.
    pub end: u32,
}

/// A block document serialized to Typst, with where each block went.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct SerializedDoc {
    pub source: String,
    /// Every block's span, in document order (parents after their children).
    pub spans: Vec<SourceSpan>,
}

/// Where a click in the preview leads: `kind` says which fields are set.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PreviewJump {
    /// `"file"` (`file`, `offset`), `"url"` (`url`) or `"position"` (`page`,
    /// `x`, `y`).
    pub kind: String,
    /// The source file (`/doc.typ`).
    pub file: Option<String>,
    /// A byte offset in `file`.
    pub offset: Option<u32>,
    /// An external link.
    pub url: Option<String>,
    /// An internal link's zero-based page.
    pub page: Option<u32>,
    /// Points from that page's left edge.
    pub x: Option<f64>,
    /// Points from that page's top edge.
    pub y: Option<f64>,
}

impl From<mycel_world::Jump> for PreviewJump {
    fn from(jump: mycel_world::Jump) -> Self {
        match jump {
            mycel_world::Jump::File { file, offset } => Self {
                kind: "file".into(),
                file: Some(file),
                offset: Some(u32::try_from(offset).unwrap_or(u32::MAX)),
                ..Self::default()
            },
            mycel_world::Jump::Url { url } => Self {
                kind: "url".into(),
                url: Some(url),
                ..Self::default()
            },
            mycel_world::Jump::Position { page, x, y } => Self {
                kind: "position".into(),
                page: Some(u32::try_from(page).unwrap_or(u32::MAX)),
                x: Some(x),
                y: Some(y),
                ..Self::default()
            },
        }
    }
}

/// A point on a page: zero-based page, points from its top left.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PreviewPoint {
    pub page: u32,
    pub x: f64,
    pub y: f64,
}

/// The paths of the files `output` read, relative to the page, without the
/// page (`/doc.typ`).
fn files_read(output: &mycel_world::CompileOutput) -> Vec<String> {
    output
        .files_read
        .iter()
        .filter(|path| *path != preview::DOC_PATH)
        .map(|path| path.trim_start_matches('/').to_owned())
        .collect()
}

/// The Typst files of `engine`'s project by path (`/doc.typ`).
fn project_texts(engine: &Engine) -> HashMap<String, String> {
    engine
        .world
        .project_sources()
        .map(|source| {
            (
                source.id().vpath().get_with_slash().to_owned(),
                source.text().to_owned(),
            )
        })
        .collect()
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

impl From<mycel_world::Diagnostic> for Problem {
    fn from(d: mycel_world::Diagnostic) -> Self {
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
    }
}

/// A compile for Typst's HTML target.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct HtmlExport {
    /// The page, or nothing when the HTML compile or export failed.
    pub html: Option<String>,
    /// Errors and warnings: what HTML export ignored (page setup, placement).
    pub problems: Vec<Problem>,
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
    /// unless the page has its own (with the page's options for it,
    /// `default_args`, JSON the Typst text doesn't carry), and task items as
    /// checkboxes. The pages are drawn `width` pixels wide, as wide as they
    /// show on the screen.
    pub async fn compile(
        engine_id: u32,
        source: String,
        width: u32,
        default_args: Option<String>,
        sys: System,
    ) -> Result<Compiled, String> {
        let started = Instant::now();
        // The font store may be among the app's bundled files.
        fontstore::locate(sys.asset_base.as_ref());
        let engine = engine(engine_id);
        {
            let engine = Arc::clone(&engine);
            blocking(move || {
                let main = preview::main_of(&source, default_args.as_deref());
                let mut engine = lock(&engine);
                set_today(&mut engine);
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
        let (pages, mut known) = {
            let ok = output.ok;
            let keys = output.page_keys.clone();
            let engine = Arc::clone(&engine);
            blocking(move || {
                let engine = lock(&engine);
                let document = engine.document();
                let known = CompileDetails {
                    page_sizes: document
                        .map(|d| {
                            d.pages()
                                .iter()
                                .map(|page| PageSize {
                                    width: page.frame.width().to_pt(),
                                    height: page.frame.height().to_pt(),
                                })
                                .collect()
                        })
                        .unwrap_or_default(),
                    includes: details::include_order(&project_texts(&engine), preview::DOC_PATH),
                    ..CompileDetails::default()
                };
                let pages = if ok {
                    let document = document.ok_or("no document was compiled")?;
                    pages::draw(engine_id, document, &keys, width)?
                } else {
                    Vec::new()
                };
                Ok::<_, String>((pages, known))
            })
            .await
            .map_err(|e| format!("the pages couldn't be drawn: {e}"))??
        };
        known.page_keys = if output.ok {
            output.page_keys.clone()
        } else {
            // The shown pages stay the last successful compile's.
            lock(compile_details())
                .get(&engine_id)
                .map(|d| d.page_keys.clone())
                .unwrap_or_default()
        };
        known.files_read = files_read(&output);
        known.unresolved = output.requests.iter().map(details::describe).collect();
        known.millis = started.elapsed().as_secs_f64() * 1000.0;
        // A closed engine isn't remembered again by a compile that outran it.
        if lock(engines()).contains_key(&engine_id) {
            lock(compile_details()).insert(engine_id, known);
        } else {
            pages::forget(engine_id);
        }
        Ok(Compiled {
            ok: output.ok,
            pages,
            problems: output
                .diagnostics
                .into_iter()
                .map(Problem::from)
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

    /// The font files the engines use for family `family` (any case), one
    /// per file (a collection's faces share one), so the editor can show a
    /// page's font as the preview does; empty when there is no such family.
    pub async fn font_faces(family: String) -> Result<Vec<Vec<u8>>, String> {
        // Every engine has the same fonts; any one will do.
        let id = lock(engines())
            .keys()
            .min()
            .copied()
            .unwrap_or(FONT_ENGINE);
        with_engine(id, move |engine| font_files(&engine.world, &family)).await
    }

    /// The Typst source of `blocks` (the editor's document JSON) with each
    /// block's byte span in it, for jumps and diagnostics on blocks.
    pub fn serialize(blocks: String) -> Result<SerializedDoc, String> {
        let mut doc: mycel_doc_model::Node =
            serde_json::from_str(&blocks).map_err(|e| e.to_string())?;
        editor_doc::from_editor(&mut doc);
        let serialized = mycel_doc_model::to_typst(&doc).map_err(|e| e.to_string())?;
        let offset = |n: usize| u32::try_from(n).map_err(|_| "the document is too long".to_owned());
        let spans = serialized
            .spans
            .into_iter()
            .map(|span| {
                Ok(SourceSpan {
                    path: span
                        .path
                        .into_iter()
                        .map(offset)
                        .collect::<Result<_, String>>()?,
                    id: span.id,
                    start: offset(span.start)?,
                    end: offset(span.end)?,
                })
            })
            .collect::<Result<_, String>>()?;
        Ok(SerializedDoc {
            source: serialized.source,
            spans,
        })
    }

    /// What engine `engine_id`'s last compile knew besides its pages: page
    /// sizes and keys, the files it read and included, what it gave up
    /// fetching, how long it took. Rejects before the engine's first compile.
    pub fn details(engine_id: u32) -> Result<CompileDetails, String> {
        lock(compile_details())
            .get(&engine_id)
            .cloned()
            .ok_or_else(|| format!("engine {engine_id} hasn't compiled yet"))
    }

    /// Where a click on page `page` (zero-based) at `x`/`y` points leads, in
    /// engine `engine_id`'s last successful compile; `null` when nothing
    /// there comes from a source or a link.
    pub async fn jump_from_click(
        engine_id: u32,
        page: u32,
        x: f64,
        y: f64,
    ) -> Result<Option<PreviewJump>, String> {
        with_engine(engine_id, move |e| {
            e.jump_from_click(page as usize, x, y).map(PreviewJump::from)
        })
        .await
    }

    /// Where byte `offset` of file `path` (`/doc.typ`, as last compiled) is
    /// on engine `engine_id`'s pages: every place it shows, usually one;
    /// empty when it doesn't.
    pub async fn jump_from_cursor(
        engine_id: u32,
        path: String,
        offset: u32,
    ) -> Result<Vec<PreviewPoint>, String> {
        with_engine(engine_id, move |e| {
            e.jump_from_cursor(&path, offset as usize)
                .into_iter()
                .map(|point| PreviewPoint {
                    page: u32::try_from(point.page).unwrap_or(u32::MAX),
                    x: point.x,
                    y: point.y,
                })
                .collect()
        })
        .await
    }

    /// Typst `source` as highlighted tokens by Typst's own highlighter
    /// (`math`: the inside of an equation): UTF-16 offsets, none
    /// overlapping, tags as Typst's CSS classes without `typ-`.
    pub fn highlight(source: String, math: bool) -> Vec<highlight::HighlightToken> {
        highlight::tokens(&source, math)
    }

    /// Engine `engine_id`'s last successful compile as a PDF.
    pub async fn pdf(engine_id: u32) -> Result<Vec<u8>, String> {
        with_engine(engine_id, |e| e.pdf().map_err(|e| e.to_string())).await?
    }

    /// Engine `engine_id`'s sources compiled for Typst's HTML target, as one
    /// page (experimental in Typst: page setup and placement are ignored,
    /// and listed as warnings). Compile first, so its packages are there.
    pub async fn html(engine_id: u32) -> Result<HtmlExport, String> {
        let output = with_engine(engine_id, Engine::html).await?;
        Ok(HtmlExport {
            html: output.html,
            problems: output.diagnostics.into_iter().map(Problem::from).collect(),
        })
    }

    /// Frees engine `engine_id` and what is kept for it (its drawn pages,
    /// its files, its last compile's details); the next use makes a new one.
    pub fn close(engine_id: u32) {
        lock(engines()).remove(&engine_id);
        lock(compile_details()).remove(&engine_id);
        pages::forget(engine_id);
        crops::forget(engine_id);
        files::forget_engine(engine_id);
    }

    /// Gives engine `engine_id` a file at `path` (`/assets/photo.png`),
    /// replacing one there; later compiles read it.
    pub async fn set_file(engine_id: u32, path: String, data: Vec<u8>) -> Result<(), String> {
        with_engine(engine_id, move |e| {
            e.world.set_file(&path, data).map_err(|e| e.to_string())
        })
        .await?
    }

    /// Takes file `path` from engine `engine_id`; whether it was there.
    pub async fn remove_file(engine_id: u32, path: String) -> Result<bool, String> {
        with_engine(engine_id, move |e| {
            e.world.remove_file(&path).map_err(|e| e.to_string())
        })
        .await?
    }

    /// Where each byte range (`[start, end]`) of file `path`, as last
    /// compiled, is on engine `engine_id`'s pages: at most one rectangle a
    /// page, padded by `pad` points; none for a range that shows nothing.
    pub async fn regions(
        engine_id: u32,
        path: String,
        ranges: Vec<Vec<u32>>,
        pad: f64,
    ) -> Result<Vec<Vec<crops::PageRect>>, String> {
        let ranges = byte_ranges(&ranges)?;
        with_engine(engine_id, move |e| crops::rects(e.regions(&path, &ranges, pad))).await
    }

    /// `regions`, plus every page a block is on drawn for crops `width`
    /// pixels wide (without the boxes around cropped blocks, and without
    /// white paper: ink alone, recoloured light when `dark`), and where the
    /// text sits.
    pub async fn editor_regions(
        engine_id: u32,
        path: String,
        ranges: Vec<Vec<u32>>,
        pad: f64,
        width: u32,
        dark: bool,
    ) -> Result<crops::EditorRegions, String> {
        let ranges = byte_ranges(&ranges)?;
        with_engine(engine_id, move |e| {
            let found = e.editor_regions(&path, &ranges, pad);
            let slot = (engine_id, crops::Purpose::Regions);
            crops::editor_regions(found, e.document(), width, dark, slot)
        })
        .await?
    }

    /// `editor_regions` of the document laid out again with file `path` set
    /// to `source` under main file `main` (one column, say): every page a
    /// rectangle is on is drawn, for crops as there. The engine's files and
    /// last compile stay.
    #[expect(
        clippy::too_many_arguments,
        reason = "the facade's call, main's engine_layout_regions plus the theme"
    )]
    pub async fn layout_regions(
        engine_id: u32,
        main: String,
        path: String,
        source: String,
        ranges: Vec<Vec<u32>>,
        pad: f64,
        width: u32,
        dark: bool,
    ) -> Result<crops::EditorRegions, String> {
        let ranges = byte_ranges(&ranges)?;
        with_engine(engine_id, move |e| {
            let found = e.layout_regions(&main, &path, &source, &ranges, pad);
            let slot = (engine_id, crops::Purpose::Layout);
            crops::editor_regions(found, None, width, dark, slot)
        })
        .await?
    }

    /// Bytes `[start, end)` of `source` (file `path` under main file
    /// `main`) rendered on their own, as PNG pages `width` pixels wide with
    /// the block's areas, drawn for crops as `editor_regions` draws them: a
    /// math, raw Typst or call block before the next full compile. Empty
    /// when the snippet doesn't compile.
    #[expect(
        clippy::too_many_arguments,
        reason = "the facade's call, main's engine_render_snippet"
    )]
    pub async fn render_snippet(
        engine_id: u32,
        main: String,
        path: String,
        source: String,
        start: u32,
        end: u32,
        pad: f64,
        width: u32,
        dark: bool,
    ) -> Result<Vec<crops::SnippetPage>, String> {
        let range = byte_ranges(&[vec![start, end]])?[0];
        with_engine(engine_id, move |e| {
            crops::snippet_pages(e.render_snippet(&main, &path, &source, range, pad), width, dark)
        })
        .await?
    }

    /// The text each byte range of file `path` produced in engine
    /// `engine_id`'s last compile, and the style of its longest run.
    pub async fn texts(
        engine_id: u32,
        path: String,
        ranges: Vec<Vec<u32>>,
    ) -> Result<Vec<crops::RangeText>, String> {
        let ranges = byte_ranges(&ranges)?;
        with_engine(engine_id, move |e| {
            e.texts(&path, &ranges)
                .into_iter()
                .map(crops::RangeText::from)
                .collect()
        })
        .await
    }

    /// The main file engine `engine_id`'s last compile ran: the preview's,
    /// around the page `/doc.typ` (web `engine-host.ts` `previewMain`).
    /// The editor swaps its `#include` to lay the page out again in one
    /// column ([`Typst::layout_regions`]).
    ///
    /// # Errors
    ///
    /// Before the engine's first compile, when it has no main file.
    pub async fn preview_main(engine_id: u32) -> Result<String, String> {
        with_engine(engine_id, |e| last_main(e)).await?
    }

    /// The packages engine `engine_id`'s last successful compile used
    /// (`@preview/x:1.0.0`), `@mycel/sdk` left out.
    pub async fn used_packages(engine_id: u32) -> Result<Vec<String>, String> {
        with_engine(engine_id, |e| e.used_packages().to_vec()).await
    }

    /// The functions package `spec` exports (or a project file the page
    /// imports, `template.typ`), fetching it first when engine `engine_id`
    /// lacks it.
    pub async fn package_functions(
        engine_id: u32,
        spec: String,
    ) -> Result<Vec<inspect::FunctionInfo>, String> {
        let found = inspect::settled(
            engine_id,
            move |e| e.package_functions(&spec).map_err(|e| e.to_string()),
            |found| found.requests.clone(),
        )
        .await?;
        Ok(found.functions.into_iter().map(inspect::FunctionInfo::from).collect())
    }

    /// The functions Typst `code` defines (`#let conf(..) = ..`), read from
    /// its syntax: the signature of a template a page defines in its own
    /// preamble, which no package has.
    pub fn defined_functions(code: String) -> Vec<inspect::FunctionInfo> {
        mycel_world::defined_functions(&code).into_iter().map(inspect::FunctionInfo::from).collect()
    }

    /// Package `spec`'s plugin manifest, fetched first when needed; rejects
    /// when it isn't a usable plugin, saying why.
    pub async fn plugin_manifest(spec: String) -> Result<inspect::PluginManifest, String> {
        let manifest = inspect::settled(
            inspect::LOOKUP_ENGINE,
            move |e| e.plugin_manifest(&spec).map_err(|e| e.to_string()),
            |manifest| manifest.requests.clone(),
        )
        .await?;
        Ok(manifest.into())
    }

    /// The manifests of the plugins Mycel ships, the newest version of each.
    pub async fn builtin_plugins() -> Result<Vec<inspect::PluginManifest>, String> {
        with_engine(inspect::LOOKUP_ENGINE, |e| {
            inspect::newest_builtin_specs()
                .into_iter()
                .map(|spec| {
                    if !e.world.has_package(&spec) {
                        let files = plugins::files(&spec)
                            .ok_or_else(|| format!("{spec} isn't built in"))?;
                        for (path, data) in files {
                            e.world
                                .add_package_file(&spec, &path, data)
                                .map_err(|error| format!("package {spec}: {error}"))?;
                        }
                    }
                    e.plugin_manifest(&spec)
                        .map(inspect::PluginManifest::from)
                        .map_err(|error| format!("{spec}: {error}"))
                })
                .collect()
        })
        .await?
    }

    /// Template `spec`'s starter, fetched first when needed: its main file
    /// and the template directory's other files. `entrypoint` picks one of
    /// several starters; else the package's own. A library template's
    /// starter imports the library's version of it.
    pub async fn template_starter(
        spec: String,
        entrypoint: Option<String>,
    ) -> Result<inspect::TemplateStarter, String> {
        let pin = spec.clone();
        inspect::settled(
            inspect::LOOKUP_ENGINE,
            move |e| {
                let starter = e
                    .template_starter_for(&spec, entrypoint.as_deref())
                    .map_err(|e| e.to_string())?;
                let requests = starter.requests.clone();
                Ok((inspect::template_starter(e, &spec, starter), requests))
            },
            |(_, requests)| requests.clone(),
        )
        .await
        .map(|(mut starter, _)| {
            starter.source = package::pin_local_imports(&starter.source, &pin);
            starter
        })
    }

    /// File `path` of template `spec`'s template directory, fetched first
    /// when needed; `null` when it has none there.
    pub async fn template_file(spec: String, path: String) -> Result<Option<Vec<u8>>, String> {
        inspect::settled(
            inspect::LOOKUP_ENGINE,
            move |e| {
                let requests = if e.world.has_package(&spec) {
                    Vec::new()
                } else {
                    vec![mycel_world::Request::Package {
                        spec: spec.clone(),
                    }]
                };
                Ok((e.template_file(&spec, &path), requests))
            },
            |(_, requests)| requests.clone(),
        )
        .await
        .map(|(file, _)| file)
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

/// The web app's documents: copies of getmycel/mycel-web's `apps/web/src/` files (`../typst/`), kept the same.
const SAMPLES: &[(&str, &str)] = &[
    ("sample.typ", include_str!("../typst/sample.typ")),
    (
        "sample-ieee.typ",
        include_str!("../typst/sample-ieee.typ"),
    ),
    (
        "default-template.typ",
        include_str!("../typst/default-template.typ"),
    ),
    (
        "preview-checkboxes.typ",
        include_str!("../typst/preview-checkboxes.typ"),
    ),
];

#[cfg(test)]
mod font_tests {
    use super::*;

    #[test]
    fn a_family_s_faces_should_come_back_once_per_file() {
        let mut world = mycel_world::MycelWorld::new();
        assert!(font_files(&world, "no such family").is_empty());
        // A machine without fonts has nothing more to check.
        let Some(file) = system_fonts().first() else {
            return;
        };
        let data = std::fs::read(&file.path).unwrap();
        world.add_font(data.clone());
        world.add_font(data.clone());
        let found = font_files(&world, &file.info.family.to_uppercase());
        assert_eq!(found, [data]);
    }

    #[test]
    fn a_renewed_engine_should_drop_the_fonts_it_was_given_and_keep_its_id() {
        use typst_library::World as _;
        const ID: u32 = 4_000_123;
        let faces = |engine: &Shared| lock(engine).world.book().select_family("dejavu sans mono").count();
        let engine = engine(ID);
        let before = faces(&engine);
        // A font from an old workspace's library: here, one more copy of a face it has.
        let data = font_files(&lock(&engine).world, "DejaVu Sans Mono").remove(0);
        lock(&engine).world.add_font(data);
        assert_eq!(faces(&engine), before + 1);
        renew_engine(ID, &engine);
        assert_eq!(faces(&engine), before, "the old library's font is gone");
        assert!(Arc::ptr_eq(&engine, &self::engine(ID)), "the same engine, for whoever holds it");
        Typst::close(ID);
    }

    #[test]
    fn a_new_engine_should_list_a_package_s_functions_whose_default_is_today_before_a_compile() {
        const SPEC: &str = "@local/dated:0.1.0";
        let files = [
            ("typst.toml", "[package]\nname = \"dated\"\nversion = \"0.1.0\"\nentrypoint = \"lib.typ\"\n"),
            // Evaluated at import: `datetime.today()` is `none` without a date.
            ("lib.typ", "#let thesis(date: datetime.today(), body) = body\n"),
        ];
        let mut engine = new_engine();
        for (path, text) in files {
            engine.world.add_package_file(SPEC, path, text.as_bytes().to_vec()).unwrap();
        }
        let found = engine.package_functions(SPEC).unwrap();
        let names: Vec<&str> = found.functions.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, ["thesis"]);
    }

    #[test]
    fn preview_main_should_fail_before_a_compile_and_then_give_the_main_it_ran() {
        let mut engine = Engine::new();
        assert!(last_main(&engine).is_err(), "no compile yet");
        // What `compile` sets: the preview's main around `/doc.typ`.
        let main = preview::main(&mycel_doc_model::from_typst("= Hi"));
        engine.world.set_main(&main);
        let given = last_main(&engine).unwrap();
        assert_eq!(given, main);
        assert!(given.contains("#include \"/doc.typ\""));
    }

    #[test]
    fn a_page_should_export_as_html_with_what_html_ignores_as_warnings() {
        let mut engine = Engine::new();
        engine.world.set_main("#set page(width: 10cm)\n= Hello\nSome text.");
        let output = engine.html();
        let problems: Vec<Problem> = output.diagnostics.into_iter().map(Problem::from).collect();
        assert!(output.html.is_some_and(|html| html.contains("Some text.")));
        assert!(problems.iter().all(|p| !p.error) && !problems.is_empty());
    }
}
