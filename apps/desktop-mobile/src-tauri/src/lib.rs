//! The Mycel app shell: hosts the web UI (`apps/web`) in the system webview on
//! desktop (`WebKitGTK`, `WebView2`, `WKWebView`) and mobile (Android `WebView`,
//! `WKWebView`). On desktop the Typst engine runs natively behind the commands
//! in [`engine`]; on mobile it runs as WebAssembly inside the webview.
//!
//! The workspace is stored in SQLite ([`store`]) on every platform. On
//! desktop, pages can be linked to `.typ` files on disk ([`files`]), and the
//! window has a menu bar ([`menu`]).

mod engine;
#[cfg(mobile)]
mod export;
#[cfg(desktop)]
mod files;
mod ipc;
#[cfg(desktop)]
mod menu;
#[cfg(target_os = "linux")]
mod migrate;
#[cfg(desktop)]
mod project;
#[cfg(desktop)]
mod recent;
mod store;
#[cfg(desktop)]
pub mod thumbnail;
#[cfg(desktop)]
mod update;
#[cfg(desktop)]
mod watch;
#[cfg(desktop)]
mod zotero;
#[cfg(target_os = "linux")]
mod webkit;

use std::sync::Arc;

use tauri::Manager as _;

/// Start the app.
///
/// # Panics
/// If the Tauri runtime cannot start (no webview available).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Before GTK starts: the Wayland app id (and X11 WM_CLASS) must match the
    // desktop entry's file name, `Mycel.desktop` in the deb/rpm/AppImage, or
    // the desktop shows a generic window icon instead of ours.
    #[cfg(target_os = "linux")]
    {
        // First: it changes the environment, which is only safe before any thread starts.
        webkit::disable_dmabuf_in_appimage_on_nvidia();
        glib::set_prgname(Some("Mycel"));
        migrate::old_identifier_folders();
    }
    let builder = tauri::Builder::default();
    // A second launch (e.g. opening a `.typ` from the file manager) hands its
    // files to the running app instead of opening another window.
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let paths = files::typ_arguments(&args, std::path::Path::new(&cwd));
            app.state::<files::FilesState>()
                .open_from_outside(app, paths);
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        // Size, position and maximized/fullscreen come back on the next start.
        // Not visibility: a window closed while hidden would never show again.
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags({
                    use tauri_plugin_window_state::StateFlags;
                    StateFlags::SIZE
                        | StateFlags::POSITION
                        | StateFlags::MAXIMIZED
                        | StateFlags::FULLSCREEN
                })
                .build(),
        )
        .manage(files::FilesState::default())
        .manage(watch::LinkWatch::default())
        .manage(recent::RecentState::default())
        .manage(menu::bar::MenuBarState::default())
        // Endpoint and public key: `plugins.updater` in tauri.conf.json.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::UpdateState::default())
        .menu(menu::build)
        .on_menu_event(|app, event| menu::forward(app, event.id().as_ref()));
    // The save picker and writing to the URI it returns (`export.rs`).
    #[cfg(mobile)]
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());

    #[expect(clippy::expect_used, reason = "nothing can run without the webview")]
    let app = builder
        .manage(engine::EngineState::default())
        .invoke_handler(handlers())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            let db = app.path().app_data_dir()?.join("mycel.sqlite");
            app.manage(store::StoreState(Arc::new(store::Store::open(&db)?)));
            #[cfg(desktop)]
            {
                // Scan the system fonts while the webview loads, so the first
                // engine doesn't wait for it.
                std::thread::spawn(|| {
                    let _ = engine::system_fonts();
                });
                // Before the files from the command line, which join the list.
                recent::load(app.handle());
                // A menu bar hidden last time stays hidden (Linux and Windows).
                #[cfg(not(target_os = "macos"))]
                if let Some(window) = app.get_webview_window("main") {
                    menu::bar::restore(&window, &app.state::<store::StoreState>());
                }
                let args: Vec<String> = std::env::args().collect();
                let cwd = std::env::current_dir()?;
                let paths = files::typ_arguments(&args, &cwd);
                app.state::<files::FilesState>()
                    .open_from_outside(app.handle(), paths);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building the Mycel app");

    app.run(|_app, _event| {
        // macOS hands files from Finder over as an event, not as arguments.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = _event {
            let paths = urls.into_iter().filter_map(|url| url.to_file_path().ok());
            _app.state::<files::FilesState>()
                .open_from_outside(_app, paths);
        }
    });
}

#[cfg(desktop)]
fn handlers<R: tauri::Runtime>() -> impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        engine::engine_close,
        engine::engine_set_main,
        engine::engine_set_file,
        engine::engine_remove_file,
        engine::engine_add_font,
        engine::engine_alias_family,
        engine::engine_add_package_archive,
        engine::engine_resolve_resource,
        engine::engine_resolve_resource_error,
        engine::engine_set_context,
        engine::engine_set_today,
        engine::engine_compile,
        engine::engine_jump_from_click,
        engine::engine_jump_from_cursor,
        engine::engine_regions,
        engine::engine_editor_regions,
        engine::engine_texts,
        engine::engine_package_functions,
        engine::engine_template_starter,
        engine::engine_template_file,
        engine::engine_pdf,
        engine::engine_html,
        engine::engine_render_snippet,
        engine::engine_layout_regions,
        engine::engine_used_packages,
        engine::engine_package_paths,
        engine::engine_package_file,
        engine::engine_blocks_to_typst,
        engine::engine_typst_to_blocks,
        engine::engine_highlight,
        engine::engine_plugin_manifest,
        store::store_doc_load,
        store::store_doc_append,
        store::store_doc_compact,
        store::store_doc_remove,
        store::store_asset_put,
        store::store_asset_get,
        store::store_asset_delete,
        store::store_asset_keys,
        store::store_meta,
        store::store_set_meta,
        files::file_open_dialog,
        files::file_take_opened,
        files::file_read,
        files::file_save,
        files::file_missing,
        files::file_write_new,
        files::file_save_as_dialog,
        files::file_save_bytes,
        files::file_opened_bytes,
        files::file_reveal,
        files::link_remove,
        files::link_rename,
        files::link_get,
        files::link_find,
        files::link_opened,
        files::link_check,
        files::link_keep,
        files::link_reload,
        project::project_save_file,
        project::project_note_files,
        project::project_changed_files,
        project::folder_pick_dialog,
        project::folder_scan,
        project::folder_open,
        project::folder_write_new,
        watch::link_watch,
        update::update_check,
        update::update_download,
        update::update_install,
        zotero::zotero_local_get,
        menu::bar::menu_bar_show,
        menu::bar::menu_bar_peek,
        menu::bar::menu_bar_end_peek,
    ]
}

#[cfg(mobile)]
fn handlers<R: tauri::Runtime>() -> impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        export::file_save_bytes,
        engine::engine_close,
        engine::engine_set_main,
        engine::engine_set_file,
        engine::engine_remove_file,
        engine::engine_add_font,
        engine::engine_alias_family,
        engine::engine_add_package_archive,
        engine::engine_resolve_resource,
        engine::engine_resolve_resource_error,
        engine::engine_set_context,
        engine::engine_set_today,
        engine::engine_compile,
        engine::engine_jump_from_click,
        engine::engine_jump_from_cursor,
        engine::engine_regions,
        engine::engine_editor_regions,
        engine::engine_texts,
        engine::engine_package_functions,
        engine::engine_template_starter,
        engine::engine_template_file,
        engine::engine_pdf,
        engine::engine_html,
        engine::engine_render_snippet,
        engine::engine_layout_regions,
        engine::engine_used_packages,
        engine::engine_package_paths,
        engine::engine_package_file,
        engine::engine_blocks_to_typst,
        engine::engine_typst_to_blocks,
        engine::engine_highlight,
        engine::engine_plugin_manifest,
        store::store_doc_load,
        store::store_doc_append,
        store::store_doc_compact,
        store::store_doc_remove,
        store::store_asset_put,
        store::store_asset_get,
        store::store_asset_delete,
        store::store_asset_keys,
        store::store_meta,
        store::store_set_meta,
    ]
}
