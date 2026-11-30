//! The native Typst engine as Tauri commands: the desktop app's `EngineCore`
//! (`apps/web/src/native-host.ts`).
//!
//! One [`Engine`] lives behind a mutex. Every command runs on a blocking
//! thread, so a compile never stalls the main thread (where synchronous
//! commands would run) or the async runtime. Bytes arrive as raw IPC bodies
//! with their names in percent-encoded headers, and leave as raw responses.

use std::sync::{Arc, Mutex};

use mycel_doc_model::{Node, Serialized};
use mycel_world::{
    CompileOutput, Engine, Jump, PackageFunctions, PagePoint, ResourceResponse, TemplateStarter,
};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::State;

/// The app's engine, managed by Tauri.
pub struct EngineState(Arc<Mutex<Engine>>);

impl Default for EngineState {
    fn default() -> Self {
        let mut engine = Engine::new();
        // `MycelEngine` keeps the previous pages' SVGs, so unchanged pages
        // aren't rendered or sent over IPC again.
        engine.set_reuse_pages(true);
        Self(Arc::new(Mutex::new(engine)))
    }
}

/// Command errors reach JavaScript as rejected promises with this message.
type CommandResult<T> = Result<T, String>;

/// Run `f` with the engine on a blocking thread.
async fn with_engine<T, F>(state: &EngineState, f: F) -> CommandResult<T>
where
    T: Send + 'static,
    F: FnOnce(&mut Engine) -> CommandResult<T> + Send + 'static,
{
    let engine = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || {
        // A panic in an earlier command poisons the lock; the engine itself is
        // still usable (its state is replaced wholesale by the next calls).
        let mut engine = engine.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        f(&mut engine)
    })
    .await
    .map_err(|e| format!("engine task failed: {e}"))?
}

/// The raw body of a bytes command.
fn body(request: &Request<'_>) -> CommandResult<Vec<u8>> {
    match request.body() {
        InvokeBody::Raw(data) => Ok(data.clone()),
        InvokeBody::Json(_) => Err("expected a raw body".to_owned()),
    }
}

/// A percent-encoded header of a bytes command.
fn header(request: &Request<'_>, name: &str) -> CommandResult<String> {
    let value = request
        .headers()
        .get(name)
        .ok_or_else(|| format!("missing header `{name}`"))?
        .to_str()
        .map_err(|e| format!("header `{name}`: {e}"))?;
    percent_decode(value).ok_or_else(|| format!("header `{name}` is not valid percent-encoded UTF-8"))
}

/// Decode `%XX` escapes (as `encodeURIComponent` writes them).
fn percent_decode(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while let Some(&b) = bytes.get(i) {
        if b == b'%' {
            let hex = std::str::from_utf8(bytes.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn to_string(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[tauri::command]
pub async fn engine_set_main(state: State<'_, EngineState>, source: String) -> CommandResult<()> {
    with_engine(&state, move |e| {
        e.world.set_main(&source);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn engine_set_file(state: State<'_, EngineState>, request: Request<'_>) -> CommandResult<()> {
    let (path, data) = (header(&request, "path")?, body(&request)?);
    with_engine(&state, move |e| e.world.set_file(&path, data).map_err(to_string)).await
}

#[tauri::command]
pub async fn engine_remove_file(state: State<'_, EngineState>, path: String) -> CommandResult<bool> {
    with_engine(&state, move |e| e.world.remove_file(&path).map_err(to_string)).await
}

#[tauri::command]
pub async fn engine_add_font(state: State<'_, EngineState>, request: Request<'_>) -> CommandResult<usize> {
    let data = body(&request)?;
    with_engine(&state, move |e| Ok(e.world.add_font(data))).await
}

#[tauri::command]
pub async fn engine_add_package_archive(
    state: State<'_, EngineState>,
    request: Request<'_>,
) -> CommandResult<()> {
    let (spec, archive) = (header(&request, "spec")?, body(&request)?);
    with_engine(&state, move |e| {
        e.world.add_package_archive(&spec, &archive).map(drop).map_err(to_string)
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
    let code = header(&request, "code")?.parse::<u16>().map_err(to_string)?;
    let content_type = header(&request, "content-type")?;
    let body = body(&request)?;
    with_engine(&state, move |e| {
        e.world.resolve_resource(&kind, &key, ResourceResponse::Ok { code, content_type, body });
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn engine_resolve_resource_error(
    state: State<'_, EngineState>,
    kind: String,
    key: String,
    message: String,
) -> CommandResult<()> {
    with_engine(&state, move |e| {
        e.world.resolve_resource(&kind, &key, ResourceResponse::Error { message });
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn engine_set_context(state: State<'_, EngineState>, request: Request<'_>) -> CommandResult<()> {
    let (name, data) = (header(&request, "name")?, body(&request)?);
    with_engine(&state, move |e| {
        e.world.set_context(&name, data);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn engine_set_today(state: State<'_, EngineState>, year: i32, month: u8, day: u8) -> CommandResult<()> {
    with_engine(&state, move |e| {
        e.world.set_today(year, month, day);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn engine_compile(state: State<'_, EngineState>) -> CommandResult<CompileOutput> {
    with_engine(&state, |e| Ok(e.compile())).await
}

#[tauri::command]
pub async fn engine_jump_from_click(
    state: State<'_, EngineState>,
    page: usize,
    x: f64,
    y: f64,
) -> CommandResult<Option<Jump>> {
    with_engine(&state, move |e| Ok(e.jump_from_click(page, x, y))).await
}

#[tauri::command]
pub async fn engine_jump_from_cursor(
    state: State<'_, EngineState>,
    path: String,
    offset: usize,
) -> CommandResult<Vec<PagePoint>> {
    with_engine(&state, move |e| Ok(e.jump_from_cursor(&path, offset))).await
}

#[tauri::command]
pub async fn engine_package_functions(state: State<'_, EngineState>, spec: String) -> CommandResult<PackageFunctions> {
    with_engine(&state, move |e| e.package_functions(&spec).map_err(to_string)).await
}

#[tauri::command]
pub async fn engine_template_starter(state: State<'_, EngineState>, spec: String) -> CommandResult<TemplateStarter> {
    with_engine(&state, move |e| e.template_starter(&spec).map_err(to_string)).await
}

#[tauri::command]
pub async fn engine_template_file(
    state: State<'_, EngineState>,
    spec: String,
    path: String,
) -> CommandResult<Response> {
    with_engine(&state, move |e| {
        e.template_file(&spec, &path)
            .map(Response::new)
            .ok_or_else(|| format!("template file `{path}` not found in `{spec}`"))
    })
    .await
}

#[tauri::command]
pub async fn engine_pdf(state: State<'_, EngineState>) -> CommandResult<Response> {
    with_engine(&state, |e| e.pdf().map(Response::new).map_err(to_string)).await
}

#[tauri::command]
pub async fn engine_blocks_to_typst(doc: Node) -> CommandResult<Serialized> {
    mycel_doc_model::to_typst(&doc).map_err(to_string)
}

#[tauri::command]
pub async fn engine_typst_to_blocks(source: String) -> CommandResult<Node> {
    Ok(mycel_doc_model::from_typst(&source))
}

#[cfg(test)]
mod tests {
    use super::percent_decode;

    #[test]
    fn percent_decode_should_decode_encode_uri_component_output() {
        assert_eq!(
            percent_decode("%40preview%2Fdemo%3A0.1.0").as_deref(),
            Some("@preview/demo:0.1.0")
        );
    }

    #[test]
    fn percent_decode_should_decode_multibyte_utf8() {
        assert_eq!(percent_decode("kuva%20%C3%A4.png").as_deref(), Some("kuva ä.png"));
    }

    #[test]
    fn percent_decode_should_reject_truncated_escape() {
        assert_eq!(percent_decode("abc%4"), None);
    }
}
