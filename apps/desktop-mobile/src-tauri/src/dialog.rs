//! Native message dialogs that aren't about files: yes/no questions the
//! webview can't ask itself. `window.confirm` never appears in `WebKitGTK`
//! (GTK has no script dialogs there) and silently answers "no", so every
//! confirmation the app needs goes through here.

use tauri::{AppHandle, Manager as _, Runtime};
use tauri_plugin_dialog::{DialogExt as _, MessageDialogButtons};

/// Ask the user to confirm an action; `true` when they choose `ok`.
///
/// `ok` labels the affirmative button ("Save", "Close", …); the other one is
/// always Cancel. The dialog is modal to the main window so it can't end up
/// behind it.
///
/// # Errors
/// If the dialog thread fails to run.
#[tauri::command]
pub async fn confirm_dialog<R: Runtime>(
    app: AppHandle<R>,
    message: String,
    ok: String,
    title: String,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = app
            .dialog()
            .message(message)
            .title(title)
            .buttons(MessageDialogButtons::OkCancelCustom(ok, "Cancel".into()));
        if let Some(window) = app.get_webview_window("main") {
            dialog = dialog.parent(&window);
        }
        dialog.blocking_show()
    })
    .await
    .map_err(|error| format!("confirmation dialog failed: {error}"))
}
