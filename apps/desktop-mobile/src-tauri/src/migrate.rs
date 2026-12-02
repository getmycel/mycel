//! The app's identifier changed from `eu.snoozyman.mycel` to
//! `dev.getmycel.mycel`. Tauri and `WebKitGTK` name the app's folders after it
//! (pages in `mycel.sqlite`, the webview's storage, the window state), so on
//! Linux, the only desktop where the old one was ever used, the old folders
//! are moved to the new names once, before anything opens them.

use std::io;
use std::path::{Path, PathBuf};

const OLD: &str = "eu.snoozyman.mycel";
const NEW: &str = "dev.getmycel.mycel";

/// Move `base/OLD` to `base/NEW` when only the old one exists. Returns
/// whether it moved anything.
fn move_folder(base: &Path) -> io::Result<bool> {
    let (old, new) = (base.join(OLD), base.join(NEW));
    if !old.is_dir() || new.exists() {
        return Ok(false);
    }
    std::fs::rename(&old, &new)?;
    Ok(true)
}

/// `$name`, or `$HOME/fallback` when it is unset or empty (the XDG rules).
fn xdg_dir(name: &str, fallback: &str) -> Option<PathBuf> {
    std::env::var_os(name)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(fallback)))
}

/// Move the data, config and cache folders of the old identifier, if any.
/// Failures are reported on stderr and otherwise ignored: the app then starts
/// with empty folders, and the old ones stay where they were.
pub fn old_identifier_folders() {
    let bases = [
        xdg_dir("XDG_DATA_HOME", ".local/share"),
        xdg_dir("XDG_CONFIG_HOME", ".config"),
        xdg_dir("XDG_CACHE_HOME", ".cache"),
    ];
    for base in bases.into_iter().flatten() {
        if let Err(error) = move_folder(&base) {
            #[expect(clippy::print_stderr, reason = "runs before logging is set up")]
            {
                eprintln!("could not move {} to {NEW}: {error}", base.join(OLD).display());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mycel-migrate-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn move_folder_should_rename_the_old_folder_with_its_files() {
        let base = scratch("rename");
        std::fs::create_dir(base.join(OLD)).unwrap();
        std::fs::write(base.join(OLD).join("mycel.sqlite"), b"pages").unwrap();
        assert!(move_folder(&base).unwrap());
        assert!(!base.join(OLD).exists());
        assert_eq!(std::fs::read(base.join(NEW).join("mycel.sqlite")).unwrap(), b"pages");
    }

    #[test]
    fn move_folder_should_leave_both_when_the_new_folder_exists() {
        let base = scratch("both");
        std::fs::create_dir(base.join(OLD)).unwrap();
        std::fs::create_dir(base.join(NEW)).unwrap();
        assert!(!move_folder(&base).unwrap());
        assert!(base.join(OLD).is_dir());
    }

    #[test]
    fn move_folder_should_do_nothing_without_an_old_folder() {
        let base = scratch("none");
        assert!(!move_folder(&base).unwrap());
        assert!(!base.join(NEW).exists());
    }
}
