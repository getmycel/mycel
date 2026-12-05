//! The native Typst engine as Tauri commands: the desktop app's `EngineCore`
//! (`apps/web/src/native-host.ts`).
//!
//! Each editor pane has its own [`Engine`] behind a mutex, chosen by the
//! `engine` id every command takes. Every command runs on a blocking
//! thread, so a compile never stalls the main thread (where synchronous
//! commands would run) or the async runtime. Bytes arrive as raw IPC bodies
//! with their names in percent-encoded headers, and leave as raw responses.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};
#[cfg(desktop)]
use std::sync::OnceLock;

use mycel_doc_model::{Node, Serialized};
use mycel_world::{
    CompileOutput, EditorRegions, Engine, HtmlOutput, SnippetPage, Jump, PackageFunctions, PagePoint, PageRect, PluginManifest, RangeText,
    ResourceResponse, TemplateStarter,
};
use tauri::ipc::{Request, Response};
use tauri::State;

use crate::ipc::{body, header, to_string, CommandResult};

/// The fonts installed on this machine, scanned once per run (the scan reads
/// every font file's metadata). Each engine registers them; a face is only
/// read from disk when a document uses it.
#[cfg(desktop)]
pub fn system_fonts() -> &'static [mycel_world::FontFile] {
    static FONTS: OnceLock<Vec<mycel_world::FontFile>> = OnceLock::new();
    FONTS.get_or_init(|| {
        let started = std::time::Instant::now();
        let fonts = mycel_world::system_fonts();
        log::info!("found {} system font faces in {:?}", fonts.len(), started.elapsed());
        fonts
    })
}

/// The app's engines by id, managed by Tauri: one per open editor pane
/// (`apps/web/src/native-host.ts` numbers them). Each has its own lock, so
/// two panes compile at the same time.
#[derive(Default)]
pub struct EngineState(Mutex<HashMap<u32, Arc<Mutex<Engine>>>>);

impl EngineState {
    /// Engine `id`, made on first use.
    fn get(&self, id: u32) -> Arc<Mutex<Engine>> {
        let mut engines = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        Arc::clone(engines.entry(id).or_insert_with(|| {
            let mut engine = Engine::new();
            // `MycelEngine` keeps the previous pages' SVGs, so unchanged pages
            // aren't rendered or sent over IPC again.
            engine.set_reuse_pages(true);
            #[cfg(desktop)]
            engine.world.add_font_files(system_fonts());
            Arc::new(Mutex::new(engine))
        }))
    }

    /// Drop engine `id`; a command still running keeps it until it ends.
    fn remove(&self, id: u32) -> bool {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(&id)
            .is_some()
    }
}

/// The `engine` header of a bytes command: which engine it is for.
fn engine_id(request: &Request<'_>) -> CommandResult<u32> {
    header(request, "engine")?.parse().map_err(to_string)
}

/// Run `f` with engine `id` on a blocking thread.
async fn with_engine<T, F>(state: &EngineState, id: u32, f: F) -> CommandResult<T>
where
    T: Send + 'static,
    F: FnOnce(&mut Engine) -> CommandResult<T> + Send + 'static,
{
    let engine = state.get(id);
    tauri::async_runtime::spawn_blocking(move || {
        // A panic in an earlier command poisons the lock; the engine itself is
        // still usable (its state is replaced wholesale by the next calls).
        let mut engine = engine.lock().unwrap_or_else(PoisonError::into_inner);
        f(&mut engine)
    })
    .await
    .map_err(|e| format!("engine task failed: {e}"))?
}

/// Free engine `engine` (its pane closed); returns whether it existed.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes command state by value"
)]
pub fn engine_close(state: State<'_, EngineState>, engine: u32) -> bool {
    state.remove(engine)
}

#[tauri::command]
pub async fn engine_set_main(
    state: State<'_, EngineState>,
    engine: u32,
    source: String,
) -> CommandResult<()> {
    with_engine(&state, engine, move |e| {
        e.world.set_main(&source);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn engine_set_file(
    state: State<'_, EngineState>,
    request: Request<'_>,
) -> CommandResult<()> {
    let (path, data) = (header(&request, "path")?, body(&request)?);
    with_engine(&state, engine_id(&request)?, move |e| {
        e.world.set_file(&path, data).map_err(to_string)
    })
    .await
}

#[tauri::command]
pub async fn engine_alias_family(
    state: State<'_, EngineState>,
    engine: u32,
    alias: String,
    target: String,
) -> CommandResult<usize> {
    with_engine(&state, engine, move |e| Ok(e.world.alias_family(&alias, &target))).await
}

#[tauri::command]
pub async fn engine_remove_file(
    state: State<'_, EngineState>,
    engine: u32,
    path: String,
) -> CommandResult<bool> {
    with_engine(&state, engine, move |e| {
        e.world.remove_file(&path).map_err(to_string)
    })
    .await
}

#[tauri::command]
pub async fn engine_add_font(
    state: State<'_, EngineState>,
    request: Request<'_>,
) -> CommandResult<usize> {
    let data = body(&request)?;
    with_engine(&state, engine_id(&request)?, move |e| {
        Ok(e.world.add_font(data))
    })
    .await
}

#[tauri::command]
pub async fn engine_add_package_archive(
    state: State<'_, EngineState>,
    request: Request<'_>,
) -> CommandResult<()> {
    let (spec, archive) = (header(&request, "spec")?, body(&request)?);
    with_engine(&state, engine_id(&request)?, move |e| {
        e.world
            .add_package_archive(&spec, &archive)
            .map(drop)
            .map_err(to_string)
    })
    .await
}

#[tauri::command]
pub async fn engine_resolve_resource(
    state: State<'_, EngineState>,
    request: Request<'_>,
) -> CommandResult<()> {
    let kind = header(&request, "kind")?;
    let key = header(&request, "key")?;
    let code = header(&request, "code")?
        .parse::<u16>()
        .map_err(to_string)?;
    let content_type = header(&request, "content-type")?;
    let body = body(&request)?;
    with_engine(&state, engine_id(&request)?, move |e| {
        e.world.resolve_resource(
            &kind,
            &key,
            ResourceResponse::Ok {
                code,
                content_type,
                body,
            },
        );
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn engine_resolve_resource_error(
    state: State<'_, EngineState>,
    engine: u32,
    kind: String,
    key: String,
    message: String,
) -> CommandResult<()> {
    with_engine(&state, engine, move |e| {
        e.world
            .resolve_resource(&kind, &key, ResourceResponse::Error { message });
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn engine_set_context(
    state: State<'_, EngineState>,
    request: Request<'_>,
) -> CommandResult<()> {
    let (name, data) = (header(&request, "name")?, body(&request)?);
    with_engine(&state, engine_id(&request)?, move |e| {
        e.world.set_context(&name, data);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn engine_set_today(
    state: State<'_, EngineState>,
    engine: u32,
    year: i32,
    month: u8,
    day: u8,
) -> CommandResult<()> {
    with_engine(&state, engine, move |e| {
        e.world.set_today(year, month, day);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn engine_compile(
    state: State<'_, EngineState>,
    engine: u32,
) -> CommandResult<CompileOutput> {
    with_engine(&state, engine, |e| Ok(e.compile())).await
}

#[tauri::command]
pub async fn engine_jump_from_click(
    state: State<'_, EngineState>,
    engine: u32,
    page: usize,
    x: f64,
    y: f64,
) -> CommandResult<Option<Jump>> {
    with_engine(&state, engine, move |e| Ok(e.jump_from_click(page, x, y))).await
}

#[tauri::command]
pub async fn engine_jump_from_cursor(
    state: State<'_, EngineState>,
    engine: u32,
    path: String,
    offset: usize,
) -> CommandResult<Vec<PagePoint>> {
    with_engine(&state, engine, move |e| {
        Ok(e.jump_from_cursor(&path, offset))
    })
    .await
}

#[tauri::command]
pub async fn engine_regions(
    state: State<'_, EngineState>,
    engine: u32,
    path: String,
    ranges: Vec<(usize, usize)>,
    pad: f64,
) -> CommandResult<Vec<Vec<PageRect>>> {
    with_engine(&state, engine, move |e| Ok(e.regions(&path, &ranges, pad))).await
}

#[tauri::command]
pub async fn engine_editor_regions(
    state: State<'_, EngineState>,
    engine: u32,
    path: String,
    ranges: Vec<(usize, usize)>,
    pad: f64,
) -> CommandResult<EditorRegions> {
    with_engine(&state, engine, move |e| Ok(e.editor_regions(&path, &ranges, pad))).await
}

#[tauri::command]
pub async fn engine_texts(
    state: State<'_, EngineState>,
    engine: u32,
    path: String,
    ranges: Vec<(usize, usize)>,
) -> CommandResult<Vec<RangeText>> {
    with_engine(&state, engine, move |e| Ok(e.texts(&path, &ranges))).await
}

#[tauri::command]
pub async fn engine_package_functions(
    state: State<'_, EngineState>,
    engine: u32,
    spec: String,
) -> CommandResult<PackageFunctions> {
    with_engine(&state, engine, move |e| {
        e.package_functions(&spec).map_err(to_string)
    })
    .await
}

#[tauri::command]
pub async fn engine_template_starter(
    state: State<'_, EngineState>,
    engine: u32,
    spec: String,
    entrypoint: Option<String>,
) -> CommandResult<TemplateStarter> {
    with_engine(&state, engine, move |e| {
        e.template_starter_for(&spec, entrypoint.as_deref()).map_err(to_string)
    })
    .await
}

#[tauri::command]
pub async fn engine_template_file(
    state: State<'_, EngineState>,
    engine: u32,
    spec: String,
    path: String,
) -> CommandResult<Response> {
    with_engine(&state, engine, move |e| {
        e.template_file(&spec, &path)
            .map(Response::new)
            .ok_or_else(|| format!("template file `{path}` not found in `{spec}`"))
    })
    .await
}

#[tauri::command]
pub async fn engine_pdf(state: State<'_, EngineState>, engine: u32) -> CommandResult<Response> {
    with_engine(&state, engine, |e| {
        e.pdf().map(Response::new).map_err(to_string)
    })
    .await
}

/// The packages the last successful compile used; see `Engine::used_packages`.
#[tauri::command]
pub async fn engine_used_packages(state: State<'_, EngineState>, engine: u32) -> CommandResult<Vec<String>> {
    with_engine(&state, engine, |e| Ok(e.used_packages().to_vec())).await
}

/// The file paths of loaded package `spec` (empty if not loaded).
#[tauri::command]
pub async fn engine_package_paths(state: State<'_, EngineState>, engine: u32, spec: String) -> CommandResult<Vec<String>> {
    with_engine(&state, engine, move |e| Ok(e.world.package_paths(&spec).unwrap_or_default())).await
}

/// One file of loaded package `spec`, as raw bytes.
#[tauri::command]
pub async fn engine_package_file(
    state: State<'_, EngineState>,
    engine: u32,
    spec: String,
    path: String,
) -> CommandResult<Response> {
    with_engine(&state, engine, move |e| {
        e.world
            .package_bytes(&spec, &path)
            .map(|bytes| Response::new(bytes.to_vec()))
            .ok_or_else(|| format!("`{path}` not found in `{spec}`"))
    })
    .await
}

/// One block rendered on its own; see `Engine::render_snippet`.
#[tauri::command]
#[expect(clippy::too_many_arguments, reason = "a Tauri command's arguments are its JSON fields")]
pub async fn engine_render_snippet(
    state: State<'_, EngineState>,
    engine: u32,
    main: String,
    path: String,
    source: String,
    start: usize,
    end: usize,
    pad: f64,
) -> CommandResult<Vec<SnippetPage>> {
    with_engine(&state, engine, move |e| Ok(e.render_snippet(&main, &path, &source, (start, end), pad))).await
}

/// The document laid out once more; see `Engine::layout_regions`.
#[tauri::command]
pub async fn engine_layout_regions(
    state: State<'_, EngineState>,
    engine: u32,
    main: String,
    path: String,
    source: String,
    ranges: Vec<(usize, usize)>,
    pad: f64,
) -> CommandResult<EditorRegions> {
    with_engine(&state, engine, move |e| Ok(e.layout_regions(&main, &path, &source, &ranges, pad))).await
}

#[tauri::command]
pub async fn engine_html(state: State<'_, EngineState>, engine: u32) -> CommandResult<HtmlOutput> {
    with_engine(&state, engine, |e| Ok(e.html())).await
}

#[tauri::command]
pub async fn engine_blocks_to_typst(doc: Node) -> CommandResult<Serialized> {
    mycel_doc_model::to_typst(&doc).map_err(to_string)
}

#[tauri::command]
pub async fn engine_typst_to_blocks(source: String) -> CommandResult<Node> {
    Ok(mycel_doc_model::from_typst(&source))
}

/// The plugin manifest (`[tool.mycel]`) of the package `spec`.
#[tauri::command]
pub async fn engine_plugin_manifest(
    state: State<'_, EngineState>,
    engine: u32,
    spec: String,
) -> CommandResult<PluginManifest> {
    with_engine(&state, engine, move |e| e.plugin_manifest(&spec).map_err(to_string)).await
}

/// `source` as highlighted HTML for the editor's source fields.
#[tauri::command]
pub async fn engine_highlight(source: String, math: bool) -> CommandResult<String> {
    Ok(mycel_doc_model::highlight_html(&source, math))
}
