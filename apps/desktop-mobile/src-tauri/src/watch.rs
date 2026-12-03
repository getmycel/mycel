//! Watching the files that open pages are linked to (desktop only), so a
//! change made by another program reaches the UI while the page is open.
//!
//! The UI says which pages are open (`link_watch`); their files' folders are
//! watched, not the files, because editors save by writing a temporary file
//! and renaming it over the original (a watch on the old file would die).
//! Events are debounced and filtered by path, and a file only counts as
//! changed when its bytes differ from what Mycel last read or wrote
//! (`Link.disk`), so Mycel's own saves never come back as changes.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, DebouncedEventBatch, Debouncer, new_debouncer};
use tauri::{AppHandle, Emitter as _, Runtime, State};

use crate::files::{DiskState, check_link};
use crate::ipc::CommandResult;
use crate::store::{Store, StoreError, StoreState};

/// The event telling the UI that a linked file differs from what Mycel last
/// read or wrote (or is gone). The payload is [`LinkedFileChanged`].
pub const EVENT: &str = "linked-file-changed";

/// How long file events are held back, so one save is one event.
const DEBOUNCE: Duration = Duration::from_millis(400);

/// Errors of watching.
#[derive(Debug, thiserror::Error)]
pub enum WatchError {
    #[error("couldn't watch files: {0}")]
    Notify(#[from] notify_debouncer_mini::notify::Error),
    #[error(transparent)]
    Store(#[from] StoreError),
}

/// A linked file that changed outside Mycel; the UI checks the page again
/// (`link_check`) and asks what to do.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkedFileChanged {
    pub page_id: String,
    /// [`DiskState::Changed`] or [`DiskState::Missing`], never `Same`.
    pub state: DiskState,
}

/// Linked file path → the page linked to it.
type Files = HashMap<PathBuf, String>;

/// What the debouncer thread reports to.
type Emit = Box<dyn Fn(LinkedFileChanged) + Send + 'static>;

struct Watching {
    debouncer: Debouncer<RecommendedWatcher>,
    /// Shared with the debouncer thread.
    files: Arc<Mutex<Files>>,
    /// The folders watched now.
    dirs: HashSet<PathBuf>,
}

/// The watcher of linked files, started by the first [`LinkWatch::set`].
#[derive(Clone)]
pub struct LinkWatch {
    inner: Arc<Mutex<Option<Watching>>>,
    debounce: Duration,
}

impl Default for LinkWatch {
    fn default() -> Self {
        Self::with_debounce(DEBOUNCE)
    }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    // Plain maps: a panic elsewhere can't leave them half-updated.
    mutex.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// The keys a linked file's events may carry: its path as stored, and with
/// its folder resolved (some platforms report events under the real path).
fn keys(path: &Path) -> Vec<PathBuf> {
    let mut keys = vec![path.to_path_buf()];
    if let (Some(dir), Some(name)) = (path.parent(), path.file_name())
        && let Ok(real) = std::fs::canonicalize(dir)
    {
        let resolved = real.join(name);
        if resolved != path {
            keys.push(resolved);
        }
    }
    keys
}

/// The folders to watch for `files`.
fn folders(files: &Files) -> HashSet<PathBuf> {
    files
        .keys()
        .filter_map(|path| path.parent().map(Path::to_path_buf))
        .collect()
}

/// The pages whose files are among `paths` (event paths), each once.
fn pages_for<'a>(paths: impl IntoIterator<Item = &'a Path>, files: &Files) -> Vec<String> {
    let mut pages: Vec<String> = paths
        .into_iter()
        .filter_map(|path| files.get(path).cloned())
        .collect();
    pages.sort();
    pages.dedup();
    pages
}

/// Of `pages`, those whose file differs from what Mycel last read or wrote.
/// Pages that can't be checked are left out (and logged): the UI checks a
/// page again whenever it opens.
fn changed_pages(store: &Store, pages: &[String]) -> Vec<LinkedFileChanged> {
    pages
        .iter()
        .filter_map(|page_id| match check_link(store, page_id) {
            Ok(Some(state @ (DiskState::Changed | DiskState::Missing))) => Some(LinkedFileChanged {
                page_id: page_id.clone(),
                state,
            }),
            Ok(_) => None,
            Err(error) => {
                log::warn!("couldn't check the file of page {page_id}: {error}");
                None
            }
        })
        .collect()
}

impl LinkWatch {
    /// A watcher that holds events back for `debounce`.
    #[must_use]
    pub fn with_debounce(debounce: Duration) -> Self {
        Self {
            inner: Arc::new(Mutex::new(None)),
            debounce,
        }
    }

    /// Watch exactly the files of `targets` (path, page id), dropping what was
    /// watched before. `emit` runs on the debouncer's thread for each page
    /// whose file changed; it is only used when the watcher first starts.
    ///
    /// # Errors
    /// If the platform watcher can't start. A folder that can't be watched
    /// (it doesn't exist) is skipped and tried again on the next call.
    pub fn set(
        &self,
        store: &Arc<Store>,
        targets: Vec<(PathBuf, String)>,
        emit: impl Fn(LinkedFileChanged) + Send + 'static,
    ) -> Result<(), WatchError> {
        let mut guard = lock(&self.inner);
        if guard.is_none() {
            *guard = Some(self.start(Arc::clone(store), Box::new(emit))?);
        }
        let Some(watching) = guard.as_mut() else {
            return Ok(());
        };
        let mut files = Files::new();
        for (path, page_id) in targets {
            for key in keys(&path) {
                files.insert(key, page_id.clone());
            }
        }
        let wanted = folders(&files);
        *lock(&watching.files) = files;
        for gone in watching.dirs.difference(&wanted).cloned().collect::<Vec<_>>() {
            // Best effort: the folder may be deleted already.
            let _ = watching.debouncer.watcher().unwatch(&gone);
            watching.dirs.remove(&gone);
        }
        for dir in wanted {
            if watching.dirs.contains(&dir) {
                continue;
            }
            match watching
                .debouncer
                .watcher()
                .watch(&dir, RecursiveMode::NonRecursive)
            {
                Ok(()) => {
                    watching.dirs.insert(dir);
                }
                Err(error) => log::warn!("couldn't watch {}: {error}", dir.display()),
            }
        }
        Ok(())
    }

    fn start(&self, store: Arc<Store>, emit: Emit) -> Result<Watching, WatchError> {
        let files: Arc<Mutex<Files>> = Arc::default();
        let shared = Arc::clone(&files);
        let debouncer = new_debouncer(self.debounce, move |result: DebounceEventResult| {
            let pages = {
                let files = lock(&shared);
                match result {
                    Ok(DebouncedEventBatch::Events(events)) => {
                        pages_for(events.iter().map(|event| event.path.as_path()), &files)
                    }
                    // A rescan (events were missed) or an error: look at everything.
                    other => {
                        if let Err(error) = other {
                            log::warn!("file watcher error: {error}");
                        }
                        let mut all: Vec<String> = files.values().cloned().collect();
                        all.sort();
                        all.dedup();
                        all
                    }
                }
            };
            for change in changed_pages(&store, &pages) {
                emit(change);
            }
        })?;
        Ok(Watching {
            debouncer,
            files,
            dirs: HashSet::new(),
        })
    }
}

/// Watch the files linked to `page_ids` (the pages open in the panes),
/// instead of what was watched before. Pages without a link are ignored.
#[tauri::command]
pub async fn link_watch<R: Runtime>(
    app: AppHandle<R>,
    watch: State<'_, LinkWatch>,
    store: State<'_, StoreState>,
    page_ids: Vec<String>,
) -> CommandResult<()> {
    let watch = watch.inner().clone();
    let store = Arc::clone(&store.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut targets = Vec::new();
        for page_id in page_ids {
            if let Some(link) = store.link(&page_id)? {
                targets.push((PathBuf::from(link.path), page_id.clone()));
                // The page's other files (chapters, bibliographies); best effort.
                match crate::project::file_paths(&store, &page_id) {
                    Ok(paths) => targets.extend(paths.into_iter().map(|path| (path, page_id.clone()))),
                    Err(error) => log::warn!("couldn't list the files of page {page_id}: {error}"),
                }
            }
        }
        watch.set(&store, targets, move |change| {
            if let Err(error) = app.emit(EVENT, change) {
                log::warn!("couldn't tell the UI about a changed file: {error}");
            }
        })
    })
    .await
    .map_err(|e| format!("watch task failed: {e}"))?
    .map_err(|e: WatchError| e.to_string())
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;

    use super::*;
    use crate::files::save_linked;
    use crate::store::Link;

    const SHORT: Duration = Duration::from_millis(100);
    const WAIT: Duration = Duration::from_secs(5);

    /// A fresh folder under the system's temp directory.
    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mycel-watch-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A store with page `p` linked to `path`, last known as `known`.
    fn linked(path: &Path, known: &str) -> Arc<Store> {
        let store = Arc::new(Store::in_memory().unwrap());
        let link = Link {
            path: path.display().to_string(),
            disk: Some(known.as_bytes().to_vec()),
            saved: known.to_owned(),
        };
        store.set_link("p", &link).unwrap();
        store
    }

    #[test]
    fn pages_for_should_pick_only_pages_whose_files_are_in_the_events() {
        let files: Files = HashMap::from([
            (PathBuf::from("/a/one.typ"), "p1".to_owned()),
            (PathBuf::from("/a/two.typ"), "p2".to_owned()),
        ]);
        let events = [
            Path::new("/a/one.typ"),
            Path::new("/a/.one.typ.mycel-saving"),
            Path::new("/a/other.txt"),
            Path::new("/a/one.typ"),
        ];
        assert_eq!(pages_for(events, &files), ["p1"]);
    }

    #[test]
    fn folders_should_list_each_parent_once() {
        let files: Files = HashMap::from([
            (PathBuf::from("/a/one.typ"), "p1".to_owned()),
            (PathBuf::from("/a/two.typ"), "p2".to_owned()),
            (PathBuf::from("/b/three.typ"), "p3".to_owned()),
        ]);
        let expected: HashSet<PathBuf> = [PathBuf::from("/a"), PathBuf::from("/b")].into();
        assert_eq!(folders(&files), expected);
    }

    #[test]
    fn changed_pages_should_be_empty_when_bytes_equal_the_known_ones() {
        let dir = folder("same");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "known").unwrap();
        let store = linked(&path, "known");
        let changed = changed_pages(&store, &["p".to_owned()]);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(changed, []);
    }

    #[test]
    fn changed_pages_should_report_a_file_that_differs() {
        let dir = folder("differs");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "theirs").unwrap();
        let store = linked(&path, "known");
        let changed = changed_pages(&store, &["p".to_owned()]);
        std::fs::remove_dir_all(&dir).unwrap();
        let expected = LinkedFileChanged {
            page_id: "p".to_owned(),
            state: DiskState::Changed,
        };
        assert_eq!(changed, [expected]);
    }

    #[test]
    fn changed_pages_should_report_a_deleted_file_as_missing() {
        let dir = folder("deleted");
        let path = dir.join("doc.typ");
        let store = linked(&path, "known");
        let changed = changed_pages(&store, &["p".to_owned()]);
        std::fs::remove_dir_all(&dir).unwrap();
        let expected = LinkedFileChanged {
            page_id: "p".to_owned(),
            state: DiskState::Missing,
        };
        assert_eq!(changed, [expected]);
    }

    #[test]
    fn set_should_emit_when_another_program_replaces_the_file_by_renaming() {
        let dir = folder("outside");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "known").unwrap();
        let store = linked(&path, "known");
        let (tx, rx) = mpsc::channel();
        let watch = LinkWatch::with_debounce(SHORT);
        watch
            .set(&store, vec![(path.clone(), "p".to_owned())], move |change| {
                let _ = tx.send(change);
            })
            .unwrap();
        // How editors save: a temporary file renamed over the original.
        let temp = dir.join("doc.typ~");
        std::fs::write(&temp, "theirs").unwrap();
        std::fs::rename(&temp, &path).unwrap();
        let got = rx.recv_timeout(WAIT);
        std::fs::remove_dir_all(&dir).unwrap();
        let expected = LinkedFileChanged {
            page_id: "p".to_owned(),
            state: DiskState::Changed,
        };
        assert_eq!(got, Ok(expected));
    }

    #[test]
    fn set_should_not_emit_when_mycel_saves_the_file_itself() {
        let dir = folder("own-save");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "known").unwrap();
        let store = linked(&path, "known");
        let (tx, rx) = mpsc::channel();
        let watch = LinkWatch::with_debounce(SHORT);
        watch
            .set(&store, vec![(path, "p".to_owned())], move |change| {
                let _ = tx.send(change);
            })
            .unwrap();
        save_linked(&store, "p", b"mine", "mine", false).unwrap();
        let got = rx.recv_timeout(Duration::from_secs(1));
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(got, Err(mpsc::RecvTimeoutError::Timeout));
    }

    #[test]
    fn set_should_stop_watching_a_file_that_is_no_longer_listed() {
        let dir = folder("unlisted");
        let path = dir.join("doc.typ");
        std::fs::write(&path, "known").unwrap();
        let store = linked(&path, "known");
        let (tx, rx) = mpsc::channel();
        let watch = LinkWatch::with_debounce(SHORT);
        watch
            .set(&store, vec![(path.clone(), "p".to_owned())], move |change| {
                let _ = tx.send(change);
            })
            .unwrap();
        watch.set(&store, Vec::new(), |_| {}).unwrap();
        std::fs::write(&path, "theirs").unwrap();
        let got = rx.recv_timeout(Duration::from_secs(1));
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(got, Err(mpsc::RecvTimeoutError::Timeout));
    }
}
