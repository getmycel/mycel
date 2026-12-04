//! App updates on desktop, through `tauri-plugin-updater`: the endpoint and
//! the public key are in `tauri.conf.json` (`plugins.updater`).
//!
//! The UI drives it in three steps so it can ask about unsaved changes
//! between downloading and installing: [`update_check`], [`update_download`]
//! and [`update_install`]. Installing exits the app on Windows (the
//! installer takes over) and restarts it elsewhere, so nothing may be
//! unsaved by then.
//!
//! Only bundled builds update. A binary from `cargo tauri dev` or a bare
//! `target/release` has no bundle type, and the plugin would treat it as an
//! `AppImage` and overwrite it.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_updater::{Update, UpdaterExt as _};

/// What the UI is told about a newer version.
#[derive(Debug, Serialize)]
pub struct AvailableUpdate {
    /// The new version, e.g. `0.2.0`.
    pub version: String,
    /// The release notes from the update manifest, if it has any.
    pub notes: Option<String>,
}

/// Why checking, downloading or installing an update failed.
#[derive(Debug, thiserror::Error)]
pub enum UpdateError {
    /// This build wasn't installed from a bundle (a dev or bare release binary).
    #[error("updates only work in an installed build")]
    NotInstalled,
    /// [`update_download`] or [`update_install`] ran without a found or downloaded update.
    #[error("there is no update to install; check for updates first")]
    NothingPending,
    /// The plugin failed: network, manifest, signature or installer. The message
    /// carries the whole `source()` chain, since the top-level error (for example
    /// "error sending request") hides the cause: TLS, proxy or DNS.
    #[error("{0}")]
    Updater(String),
}

impl From<tauri_plugin_updater::Error> for UpdateError {
    fn from(error: tauri_plugin_updater::Error) -> Self {
        let mut message = error.to_string();
        let mut source = std::error::Error::source(&error);
        while let Some(cause) = source {
            let text = cause.to_string();
            // Wrappers often repeat their cause's text; skip the repeats.
            if !message.ends_with(&text) {
                message.push_str(": ");
                message.push_str(&text);
            }
            source = cause.source();
        }
        Self::Updater(message)
    }
}

impl Serialize for UpdateError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

/// The update found by the last check and, once downloaded, its bytes.
#[derive(Default)]
pub struct UpdateState(Mutex<Pending>);

#[derive(Default)]
struct Pending {
    update: Option<Update>,
    bytes: Option<Vec<u8>>,
}

impl UpdateState {
    fn lock(&self) -> std::sync::MutexGuard<'_, Pending> {
        // A panic while holding the lock leaves plain data behind; keep using it.
        self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

/// Whether this build can update itself: a bundle the plugin knows how to
/// replace (`AppImage`, deb, rpm, msi, NSIS, macOS app).
fn installed() -> bool {
    tauri::utils::platform::bundle_type().is_some()
}

/// Ask the update endpoint for a newer version. `None` when this is the latest.
///
/// # Errors
/// [`UpdateError::NotInstalled`] for an unbundled build; otherwise when the
/// endpoint can't be reached or its manifest is invalid.
#[tauri::command]
pub async fn update_check<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, UpdateState>,
) -> Result<Option<AvailableUpdate>, UpdateError> {
    if !installed() {
        return Err(UpdateError::NotInstalled);
    }
    let found = app.updater()?.check().await?;
    let available = found.as_ref().map(|update| AvailableUpdate {
        version: update.version.clone(),
        notes: update.body.clone(),
    });
    let mut pending = state.lock();
    pending.update = found;
    pending.bytes = None;
    Ok(available)
}

/// Download the update found by [`update_check`]. Nothing is installed yet.
///
/// # Errors
/// [`UpdateError::NothingPending`] without a found update; otherwise when the
/// download fails.
#[tauri::command]
pub async fn update_download(state: State<'_, UpdateState>) -> Result<(), UpdateError> {
    // `Update` is cheap to clone (metadata and an HTTP client); the lock
    // isn't held across the download.
    let update = state.lock().update.clone().ok_or(UpdateError::NothingPending)?;
    let bytes = update.download(|_, _| {}, || {}).await?;
    state.lock().bytes = Some(bytes);
    Ok(())
}

/// Verify and install the downloaded update, then restart into it. On
/// Windows the installer exits the app itself.
///
/// # Errors
/// [`UpdateError::NothingPending`] before [`update_download`]; otherwise when
/// the signature doesn't match or the installer fails.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes the app handle and command state by value"
)]
pub fn update_install<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, UpdateState>,
) -> Result<(), UpdateError> {
    let (update, bytes) = {
        let mut pending = state.lock();
        match (pending.update.take(), pending.bytes.take()) {
            (Some(update), Some(bytes)) => (update, bytes),
            _ => return Err(UpdateError::NothingPending),
        }
    };
    update.install(&bytes)?;
    app.restart()
}
