//! The Mycel app shell: hosts the web UI (`apps/web`) in the system webview on
//! desktop (`WebKitGTK`, `WebView2`, `WKWebView`) and mobile (Android `WebView`,
//! `WKWebView`). On desktop the Typst engine runs natively behind the commands
//! in [`engine`]; on mobile it runs as WebAssembly inside the webview.

mod engine;

/// Start the app.
///
/// # Panics
/// If the Tauri runtime cannot start (no webview available).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[expect(clippy::expect_used, reason = "nothing can run without the webview")]
    tauri::Builder::default()
        .manage(engine::EngineState::default())
        .invoke_handler(tauri::generate_handler![
            engine::engine_set_main,
            engine::engine_set_file,
            engine::engine_remove_file,
            engine::engine_add_font,
            engine::engine_add_package_archive,
            engine::engine_resolve_resource,
            engine::engine_resolve_resource_error,
            engine::engine_set_context,
            engine::engine_set_today,
            engine::engine_compile,
            engine::engine_jump_from_click,
            engine::engine_jump_from_cursor,
            engine::engine_package_functions,
            engine::engine_template_starter,
            engine::engine_template_file,
            engine::engine_pdf,
            engine::engine_blocks_to_typst,
            engine::engine_typst_to_blocks,
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the Mycel app");
}
