//! `WebKitGTK` settings that have to be in place before GTK starts.

/// The variable that switches `WebKitGTK` from its DMA-BUF renderer to the
/// shared-memory one.
const DISABLE_DMABUF: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";

/// Turn off `WebKit`'s DMA-BUF renderer in the `AppImage` on the NVIDIA driver.
///
/// The `AppImage` bundles the build host's `WebKitGTK` (2.52 from Ubuntu 24.04).
/// On the NVIDIA driver its DMA-BUF renderer allocates GPU buffers on every
/// resize: dragging a divider grew the web process to 7.5 GB and filled the
/// VRAM, against under 1 GB with the shared-memory renderer. The system
/// `WebKit` and the Flatpak runtime's don't do this, so they keep DMA-BUF, and
/// a value the user set is kept.
///
/// The narrower `WEBKIT_DMABUF_RENDERER_FORCE_SHM=1` (shared memory, with
/// compositing kept on) didn't help: the same drag still peaked at 4–5 GB
/// and filled the VRAM. So the cost is accepted: with this variable `WebKit`
/// turns off accelerated compositing in the `AppImage` on NVIDIA. It also
/// crashes the web process on `document.startViewTransition()` in 2.48–2.52
/// (`WebKit` bug 324730), so the app must not use view transitions while
/// the `AppImage` ships this `WebKit`.
///
/// Call it first thing, before GTK, Tauri or any other thread starts.
pub fn disable_dmabuf_in_appimage_on_nvidia() {
    let disable = should_disable_dmabuf(
        std::env::var_os("APPIMAGE").is_some(),
        std::path::Path::new("/sys/module/nvidia").exists(),
        std::env::var_os(DISABLE_DMABUF).is_some(),
    );
    if disable {
        // SAFETY: called at the start of `run()`, before GTK, Tauri or any
        // other thread exists, so nothing else reads or writes the environment.
        unsafe { std::env::set_var(DISABLE_DMABUF, "1") };
    }
}

/// Whether to turn the DMA-BUF renderer off: only in the `AppImage`, only with
/// the NVIDIA driver loaded, and never over a value the user set.
fn should_disable_dmabuf(in_appimage: bool, nvidia: bool, already_set: bool) -> bool {
    in_appimage && nvidia && !already_set
}

#[cfg(test)]
mod tests {
    use super::should_disable_dmabuf;

    #[test]
    fn should_disable_dmabuf_when_appimage_runs_on_nvidia() {
        assert!(should_disable_dmabuf(true, true, false));
    }

    #[test]
    fn should_keep_dmabuf_when_not_an_appimage() {
        assert!(!should_disable_dmabuf(false, true, false));
    }

    #[test]
    fn should_keep_dmabuf_when_nvidia_driver_is_not_loaded() {
        assert!(!should_disable_dmabuf(true, false, false));
    }

    #[test]
    fn should_keep_user_value_when_variable_is_already_set() {
        assert!(!should_disable_dmabuf(true, true, true));
    }
}
