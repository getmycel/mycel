//! Saving exports (PDF, HTML, `.zip`, `.mycel`) on Android and iOS.
//!
//! The webview ignores `<a download>` links there, so the web UI hands the
//! bytes to [`file_save_bytes`] instead. The system's save picker (Android's
//! "create document", the iOS document picker) returns a URI that only the
//! platform's own APIs can open, which `tauri-plugin-fs` wraps.

use std::io::Write as _;

use tauri::ipc::Request;
use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::DialogExt as _;
use tauri_plugin_fs::{FsExt as _, OpenOptions};

use crate::ipc::{CommandResult, body, header, to_string};

/// Save bytes where the user chooses; `name` header: the suggested file
/// name. Returns where it went, or `None` when the picker was cancelled.
#[tauri::command]
pub async fn file_save_bytes<R: Runtime>(
    app: AppHandle<R>,
    request: Request<'_>,
) -> CommandResult<Option<String>> {
    let (name, data) = (header(&request, "name")?, body(&request)?);
    // The picker blocks until the user answers, so not on the async runtime.
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = app.dialog().file().set_file_name(&name);
        if let Some((_, ext)) = name.rsplit_once('.') {
            dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
        }
        let Some(picked) = dialog.blocking_save_file() else {
            return Ok(None);
        };
        let shown = picked.to_string();
        let mut options = OpenOptions::new();
        options.write(true).create(true).truncate(true);
        let mut file = app.fs().open(picked, options).map_err(to_string)?;
        file.write_all(&data).map_err(to_string)?;
        file.flush().map_err(to_string)?;
        Ok(Some(shown))
    })
    .await
    .map_err(to_string)?
}
