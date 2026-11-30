//! The Mycel app shell: hosts the web UI (`apps/web`) in the system webview on
//! desktop (`WebKitGTK`, `WebView2`, `WKWebView`) and mobile (Android `WebView`,
//! `WKWebView`). The Typst engine runs as WebAssembly inside the webview for now.

/// Start the app.
///
/// # Panics
/// If the Tauri runtime cannot start (no webview available).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[expect(clippy::expect_used, reason = "nothing can run without the webview")]
    tauri::Builder::default()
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
