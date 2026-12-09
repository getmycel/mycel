//! The app's local storage in SQLite: the workspace's Yjs documents, the
//! pages' files (content-addressed assets), and which pages are linked to a
//! `.typ` file on disk. The web UI's `DocStorage`/`AssetStore` adapters
//! (`apps/web/src/native-store.ts`) call the commands below; the webview gets
//! these few operations, never SQL.
//!
//! A document is a list of Yjs updates in the order they were made. Loading
//! returns them all; the UI then replaces the ones it loaded with a single
//! snapshot when there are many ([`Store::compact_doc`]).

use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use rusqlite::{Connection, OptionalExtension, params};
use tauri::State;
use tauri::ipc::{Request, Response};

use crate::ipc::{CommandResult, body, header, to_string};

/// Errors of the local store.
#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("database: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("couldn't create the data directory: {0}")]
    Io(#[from] std::io::Error),
}

/// Schema migrations; `PRAGMA user_version` counts how many have run.
const MIGRATIONS: &[&str] = &["CREATE TABLE doc_updates (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        data BLOB NOT NULL
    );
    CREATE INDEX doc_updates_name ON doc_updates (name, seq);
    CREATE TABLE assets (key TEXT PRIMARY KEY, data BLOB NOT NULL) WITHOUT ROWID;
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE links (
        page_id TEXT PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        disk BLOB,
        saved TEXT NOT NULL
    ) WITHOUT ROWID;",
    // A linked page's other files (chapters, bibliographies, images) as
    // Mycel last read or wrote them, relative to the linked file's folder.
    "CREATE TABLE link_files (
        page_id TEXT NOT NULL,
        rel TEXT NOT NULL,
        disk BLOB NOT NULL,
        PRIMARY KEY (page_id, rel)
    ) WITHOUT ROWID;"];

/// A stored document: its updates in order, and the sequence number of the
/// last one (for [`Store::compact_doc`]).
#[derive(Debug, Default, PartialEq, Eq)]
pub struct DocUpdates {
    pub last_seq: i64,
    pub updates: Vec<Vec<u8>>,
}

impl DocUpdates {
    /// The IPC form: `last_seq` as 8 little-endian bytes, then each update
    /// as a 4-byte little-endian length and its bytes.
    #[must_use]
    pub fn encode(&self) -> Vec<u8> {
        let size = 8 + self.updates.iter().map(|u| 4 + u.len()).sum::<usize>();
        let mut out = Vec::with_capacity(size);
        out.extend_from_slice(&self.last_seq.to_le_bytes());
        for update in &self.updates {
            // Updates are far below 4 GiB (IPC bodies couldn't carry them).
            let len = u32::try_from(update.len()).unwrap_or(u32::MAX);
            out.extend_from_slice(&len.to_le_bytes());
            out.extend_from_slice(update);
        }
        out
    }
}

/// A page linked to a `.typ` file on disk.
#[cfg_attr(mobile, expect(dead_code, reason = "files are linked on desktop only"))]
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Link {
    pub path: String,
    /// The file's bytes when Mycel last read or wrote it; `None` until the
    /// first save of a "Save as" (nothing to compare against yet).
    #[serde(skip)]
    pub disk: Option<Vec<u8>>,
    /// The page's Typst source as of that read or write: the page has
    /// unsaved changes while its source differs.
    pub saved: String,
}

/// The SQLite database behind a mutex (one connection is plenty here).
pub struct Store(Mutex<Connection>);

impl Store {
    /// Open (or create) the database at `path`, creating its directory.
    ///
    /// # Errors
    /// If the directory or database can't be created, or a migration fails.
    pub fn open(path: &Path) -> Result<Self, StoreError> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let conn = Connection::open(path)?;
        // WAL: writers don't block readers, and a crash keeps committed data.
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        Self::migrate(conn)
    }

    /// A database in memory, for tests.
    ///
    /// # Errors
    /// If SQLite can't open one or a migration fails.
    #[cfg(test)]
    pub fn in_memory() -> Result<Self, StoreError> {
        Self::migrate(Connection::open_in_memory()?)
    }

    fn migrate(mut conn: Connection) -> Result<Self, StoreError> {
        let version: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
        let tx = conn.transaction()?;
        for (version, sql) in (1_i64..).zip(MIGRATIONS).skip_while(|(v, _)| *v <= version) {
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", version)?;
        }
        tx.commit()?;
        Ok(Self(Mutex::new(conn)))
    }

    fn conn(&self) -> MutexGuard<'_, Connection> {
        // A panic while holding the lock leaves SQLite consistent (statements
        // are atomic), so the connection is still fine to use.
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Every update of document `name`, oldest first.
    ///
    /// # Errors
    /// On database errors.
    pub fn load_doc(&self, name: &str) -> Result<DocUpdates, StoreError> {
        let conn = self.conn();
        let mut stmt =
            conn.prepare_cached("SELECT seq, data FROM doc_updates WHERE name = ?1 ORDER BY seq")?;
        let mut doc = DocUpdates::default();
        for row in stmt.query_map([name], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, Vec<u8>>(1)?))
        })? {
            let (seq, data) = row?;
            doc.last_seq = seq;
            doc.updates.push(data);
        }
        Ok(doc)
    }

    /// Add an update to document `name`.
    ///
    /// # Errors
    /// On database errors.
    pub fn append_doc(&self, name: &str, update: &[u8]) -> Result<(), StoreError> {
        self.conn()
            .prepare_cached("INSERT INTO doc_updates (name, data) VALUES (?1, ?2)")?
            .execute(params![name, update])?;
        Ok(())
    }

    /// Replace document `name`'s updates up to `through_seq` with `snapshot`
    /// (which contains them). Updates appended since stay after it.
    ///
    /// # Errors
    /// On database errors; nothing changes then.
    pub fn compact_doc(
        &self,
        name: &str,
        through_seq: i64,
        snapshot: &[u8],
    ) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM doc_updates WHERE name = ?1 AND seq <= ?2",
            params![name, through_seq],
        )?;
        // The snapshot takes the place of the deleted rows: a sequence
        // number below every remaining one, so it still loads first.
        let first: Option<i64> = tx.query_row(
            "SELECT MIN(seq) FROM doc_updates WHERE name = ?1",
            [name],
            |row| row.get(0),
        )?;
        match first {
            Some(_) => tx.execute(
                "INSERT INTO doc_updates (seq, name, data) VALUES (?1, ?2, ?3)",
                params![through_seq, name, snapshot],
            )?,
            None => tx.execute(
                "INSERT INTO doc_updates (name, data) VALUES (?1, ?2)",
                params![name, snapshot],
            )?,
        };
        tx.commit()?;
        Ok(())
    }

    /// Forget document `name`.
    ///
    /// # Errors
    /// On database errors.
    pub fn remove_doc(&self, name: &str) -> Result<(), StoreError> {
        self.conn()
            .execute("DELETE FROM doc_updates WHERE name = ?1", [name])?;
        Ok(())
    }

    /// Keep `data` under `key` (the UI's SHA-256 of it); a key already
    /// stored keeps its bytes.
    ///
    /// # Errors
    /// On database errors.
    pub fn put_asset(&self, key: &str, data: &[u8]) -> Result<(), StoreError> {
        self.conn().execute(
            "INSERT OR IGNORE INTO assets (key, data) VALUES (?1, ?2)",
            params![key, data],
        )?;
        Ok(())
    }

    /// The bytes stored under `key`.
    ///
    /// # Errors
    /// On database errors.
    pub fn get_asset(&self, key: &str) -> Result<Option<Vec<u8>>, StoreError> {
        Ok(self
            .conn()
            .query_row("SELECT data FROM assets WHERE key = ?1", [key], |row| {
                row.get(0)
            })
            .optional()?)
    }

    /// Forget the bytes under `key`.
    ///
    /// # Errors
    /// On database errors.
    pub fn delete_asset(&self, key: &str) -> Result<(), StoreError> {
        self.conn()
            .execute("DELETE FROM assets WHERE key = ?1", [key])?;
        Ok(())
    }

    /// Every stored asset key.
    ///
    /// # Errors
    /// On database errors.
    pub fn asset_keys(&self) -> Result<Vec<String>, StoreError> {
        let conn = self.conn();
        let mut stmt = conn.prepare("SELECT key FROM assets")?;
        let keys = stmt
            .query_map([], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        Ok(keys)
    }

    /// A value of the store's own bookkeeping (e.g. whether `IndexedDB` data
    /// was copied over).
    ///
    /// # Errors
    /// On database errors.
    pub fn meta(&self, key: &str) -> Result<Option<String>, StoreError> {
        Ok(self
            .conn()
            .query_row("SELECT value FROM meta WHERE key = ?1", [key], |row| {
                row.get(0)
            })
            .optional()?)
    }

    /// Set a bookkeeping value.
    ///
    /// # Errors
    /// On database errors.
    pub fn set_meta(&self, key: &str, value: &str) -> Result<(), StoreError> {
        self.conn().execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }
}

/// Pages linked to `.typ` files: only the desktop app opens files from disk.
#[cfg_attr(mobile, expect(dead_code, reason = "files are linked on desktop only"))]
impl Store {
    /// The file page `page_id` is linked to.
    ///
    /// # Errors
    /// On database errors.
    pub fn link(&self, page_id: &str) -> Result<Option<Link>, StoreError> {
        Ok(self
            .conn()
            .query_row(
                "SELECT path, disk, saved FROM links WHERE page_id = ?1",
                [page_id],
                |row| {
                    Ok(Link {
                        path: row.get(0)?,
                        disk: row.get(1)?,
                        saved: row.get(2)?,
                    })
                },
            )
            .optional()?)
    }

    /// The page linked to the file at `path`.
    ///
    /// # Errors
    /// On database errors.
    pub fn page_for_path(&self, path: &str) -> Result<Option<String>, StoreError> {
        Ok(self
            .conn()
            .query_row("SELECT page_id FROM links WHERE path = ?1", [path], |row| {
                row.get(0)
            })
            .optional()?)
    }

    /// Point page `page_id`'s link at `path`, the same file after a rename.
    /// What is known about it and its other files stays: the bytes didn't
    /// change, and the other files are relative to the same folder.
    ///
    /// # Errors
    /// On database errors.
    pub fn move_link(&self, page_id: &str, path: &str) -> Result<(), StoreError> {
        self.conn().execute(
            "UPDATE links SET path = ?2 WHERE page_id = ?1",
            params![page_id, path],
        )?;
        Ok(())
    }

    /// Forget page `page_id`'s file link (the file itself is left alone).
    ///
    /// # Errors
    /// On database errors.
    pub fn remove_link(&self, page_id: &str) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM links WHERE page_id = ?1", [page_id])?;
        tx.execute("DELETE FROM link_files WHERE page_id = ?1", [page_id])?;
        tx.commit()?;
        Ok(())
    }

    /// Page `page_id`'s other files as Mycel last read or wrote them:
    /// (path relative to the linked file's folder, bytes), by path.
    ///
    /// # Errors
    /// On database errors.
    pub fn link_files(&self, page_id: &str) -> Result<Vec<(String, Vec<u8>)>, StoreError> {
        let conn = self.conn();
        let mut statement =
            conn.prepare("SELECT rel, disk FROM link_files WHERE page_id = ?1 ORDER BY rel")?;
        let rows = statement.query_map([page_id], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Record one of page `page_id`'s files as Mycel read or wrote it;
    /// `None` forgets it (the file is gone).
    ///
    /// # Errors
    /// On database errors.
    pub fn set_link_file(&self, page_id: &str, rel: &str, disk: Option<&[u8]>) -> Result<(), StoreError> {
        let conn = self.conn();
        match disk {
            Some(disk) => conn.execute(
                "INSERT INTO link_files (page_id, rel, disk) VALUES (?1, ?2, ?3)
                 ON CONFLICT (page_id, rel) DO UPDATE SET disk = excluded.disk",
                params![page_id, rel, disk],
            )?,
            None => conn.execute(
                "DELETE FROM link_files WHERE page_id = ?1 AND rel = ?2",
                params![page_id, rel],
            )?,
        };
        Ok(())
    }

    /// Replace everything recorded about page `page_id`'s files with `files`.
    ///
    /// # Errors
    /// On database errors; nothing changes then.
    pub fn replace_link_files(&self, page_id: &str, files: &[(String, Vec<u8>)]) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM link_files WHERE page_id = ?1", [page_id])?;
        for (rel, disk) in files {
            tx.execute(
                "INSERT INTO link_files (page_id, rel, disk) VALUES (?1, ?2, ?3)",
                params![page_id, rel, disk],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Link page `page_id` to `link.path`, replacing its previous link and
    /// any other page's link to that file (a file belongs to one page).
    ///
    /// # Errors
    /// On database errors; nothing changes then.
    pub fn set_link(&self, page_id: &str, link: &Link) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        // What is known about other files is only good next to the same
        // linked file: a page linked elsewhere, or another page that loses
        // this file, starts over.
        tx.execute(
            "DELETE FROM link_files WHERE page_id IN (
                SELECT page_id FROM links
                WHERE (page_id = ?1 AND path <> ?2) OR (path = ?2 AND page_id <> ?1)
            )",
            params![page_id, link.path],
        )?;
        tx.execute(
            "DELETE FROM links WHERE page_id = ?1 OR path = ?2",
            params![page_id, link.path],
        )?;
        tx.execute(
            "INSERT INTO links (page_id, path, disk, saved) VALUES (?1, ?2, ?3, ?4)",
            params![page_id, link.path, link.disk, link.saved],
        )?;
        tx.commit()?;
        Ok(())
    }
}

/// The app's store, managed by Tauri.
pub struct StoreState(pub Arc<Store>);

/// Run `f` with the store on a blocking thread (SQLite calls block).
pub async fn with_store<T, F>(state: &StoreState, f: F) -> CommandResult<T>
where
    T: Send + 'static,
    F: FnOnce(&Store) -> Result<T, StoreError> + Send + 'static,
{
    let store = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || f(&store).map_err(to_string))
        .await
        .map_err(|e| format!("store task failed: {e}"))?
}

#[tauri::command]
pub async fn store_doc_load(state: State<'_, StoreState>, name: String) -> CommandResult<Response> {
    with_store(&state, move |s| {
        Ok(Response::new(s.load_doc(&name)?.encode()))
    })
    .await
}

#[tauri::command]
pub async fn store_doc_append(
    state: State<'_, StoreState>,
    request: Request<'_>,
) -> CommandResult<()> {
    let (name, update) = (header(&request, "name")?, body(&request)?);
    with_store(&state, move |s| s.append_doc(&name, &update)).await
}

#[tauri::command]
pub async fn store_doc_compact(
    state: State<'_, StoreState>,
    request: Request<'_>,
) -> CommandResult<()> {
    let (name, snapshot) = (header(&request, "name")?, body(&request)?);
    let through: i64 = header(&request, "through")?.parse().map_err(to_string)?;
    with_store(&state, move |s| s.compact_doc(&name, through, &snapshot)).await
}

#[tauri::command]
pub async fn store_doc_remove(state: State<'_, StoreState>, name: String) -> CommandResult<()> {
    with_store(&state, move |s| s.remove_doc(&name)).await
}

#[tauri::command]
pub async fn store_asset_put(
    state: State<'_, StoreState>,
    request: Request<'_>,
) -> CommandResult<()> {
    let (key, data) = (header(&request, "key")?, body(&request)?);
    with_store(&state, move |s| s.put_asset(&key, &data)).await
}

/// The asset's bytes; rejects with `missing` when there are none.
#[tauri::command]
pub async fn store_asset_get(state: State<'_, StoreState>, key: String) -> CommandResult<Response> {
    with_store(&state, move |s| s.get_asset(&key))
        .await?
        .map(Response::new)
        .ok_or_else(|| "missing".to_owned())
}

#[tauri::command]
pub async fn store_asset_delete(state: State<'_, StoreState>, key: String) -> CommandResult<()> {
    with_store(&state, move |s| s.delete_asset(&key)).await
}

#[tauri::command]
pub async fn store_asset_keys(state: State<'_, StoreState>) -> CommandResult<Vec<String>> {
    with_store(&state, Store::asset_keys).await
}

#[tauri::command]
pub async fn store_meta(
    state: State<'_, StoreState>,
    key: String,
) -> CommandResult<Option<String>> {
    with_store(&state, move |s| s.meta(&key)).await
}

#[tauri::command]
pub async fn store_set_meta(
    state: State<'_, StoreState>,
    key: String,
    value: String,
) -> CommandResult<()> {
    with_store(&state, move |s| s.set_meta(&key, &value)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> Store {
        Store::in_memory().unwrap()
    }

    #[test]
    fn load_doc_should_return_updates_in_order_when_appended() {
        let s = store();
        s.append_doc("a", b"one").unwrap();
        s.append_doc("b", b"other").unwrap();
        s.append_doc("a", b"two").unwrap();
        assert_eq!(
            s.load_doc("a").unwrap().updates,
            vec![b"one".to_vec(), b"two".to_vec()]
        );
    }

    #[test]
    fn compact_doc_should_keep_updates_appended_after_the_load() {
        let s = store();
        s.append_doc("a", b"one").unwrap();
        s.append_doc("a", b"two").unwrap();
        let loaded = s.load_doc("a").unwrap();
        s.append_doc("a", b"three").unwrap();
        s.compact_doc("a", loaded.last_seq, b"snapshot").unwrap();
        assert_eq!(
            s.load_doc("a").unwrap().updates,
            vec![b"snapshot".to_vec(), b"three".to_vec()]
        );
    }

    #[test]
    fn compact_doc_should_leave_only_the_snapshot_when_nothing_was_appended() {
        let s = store();
        s.append_doc("a", b"one").unwrap();
        let loaded = s.load_doc("a").unwrap();
        s.compact_doc("a", loaded.last_seq, b"snapshot").unwrap();
        s.append_doc("a", b"next").unwrap();
        assert_eq!(
            s.load_doc("a").unwrap().updates,
            vec![b"snapshot".to_vec(), b"next".to_vec()]
        );
    }

    #[test]
    fn remove_doc_should_forget_only_that_document() {
        let s = store();
        s.append_doc("a", b"one").unwrap();
        s.append_doc("b", b"two").unwrap();
        s.remove_doc("a").unwrap();
        assert_eq!(
            (
                s.load_doc("a").unwrap().updates.len(),
                s.load_doc("b").unwrap().updates.len()
            ),
            (0, 1)
        );
    }

    #[test]
    fn encode_should_frame_each_update_with_its_length() {
        let doc = DocUpdates {
            last_seq: 7,
            updates: vec![b"ab".to_vec(), Vec::new()],
        };
        assert_eq!(
            doc.encode(),
            [7, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, b'a', b'b', 0, 0, 0, 0]
        );
    }

    #[test]
    fn put_asset_should_keep_the_first_bytes_when_the_key_exists() {
        let s = store();
        s.put_asset("k", b"first").unwrap();
        s.put_asset("k", b"second").unwrap();
        assert_eq!(s.get_asset("k").unwrap(), Some(b"first".to_vec()));
    }

    #[test]
    fn delete_asset_should_remove_its_key() {
        let s = store();
        s.put_asset("k", b"x").unwrap();
        s.put_asset("j", b"y").unwrap();
        s.delete_asset("k").unwrap();
        assert_eq!(s.asset_keys().unwrap(), vec!["j".to_owned()]);
    }

    #[test]
    fn set_meta_should_replace_the_value() {
        let s = store();
        s.set_meta("m", "1").unwrap();
        s.set_meta("m", "2").unwrap();
        assert_eq!(s.meta("m").unwrap().as_deref(), Some("2"));
    }

    #[test]
    fn set_link_should_take_the_file_from_another_page() {
        let s = store();
        let link = Link {
            path: "/x/a.typ".to_owned(),
            disk: None,
            saved: String::new(),
        };
        s.set_link("p1", &link).unwrap();
        s.set_link("p2", &link).unwrap();
        assert_eq!(
            (s.link("p1").unwrap(), s.page_for_path("/x/a.typ").unwrap()),
            (None, Some("p2".to_owned()))
        );
    }

    #[test]
    fn remove_link_should_forget_only_that_pages_link() {
        let s = store();
        let link = |path: &str| Link { path: path.to_owned(), disk: None, saved: String::new() };
        s.set_link("p", &link("/a.mycel")).unwrap();
        s.set_link("q", &link("/b.mycel")).unwrap();
        s.remove_link("p").unwrap();
        assert!(s.link("p").unwrap().is_none());
        assert_eq!(s.link("q").unwrap().map(|l| l.path).as_deref(), Some("/b.mycel"));
    }

    /// What `link_files` returns for a page with no known files.
    const NO_FILES: [(String, Vec<u8>); 0] = [];

    fn plain_link(path: &str) -> Link {
        Link { path: path.to_owned(), disk: None, saved: String::new() }
    }

    #[test]
    fn set_link_file_should_replace_and_forget_a_files_bytes() {
        let s = store();
        s.set_link_file("p", "ch1.typ", Some(b"one")).unwrap();
        s.set_link_file("p", "ch1.typ", Some(b"two")).unwrap();
        s.set_link_file("p", "refs.bib", Some(b"bib")).unwrap();
        s.set_link_file("p", "refs.bib", None).unwrap();
        assert_eq!(s.link_files("p").unwrap(), vec![("ch1.typ".to_owned(), b"two".to_vec())]);
    }

    #[test]
    fn replace_link_files_should_drop_files_not_listed() {
        let s = store();
        s.set_link_file("p", "old.typ", Some(b"x")).unwrap();
        s.replace_link_files("p", &[("new.typ".to_owned(), b"y".to_vec())]).unwrap();
        assert_eq!(s.link_files("p").unwrap(), vec![("new.typ".to_owned(), b"y".to_vec())]);
    }

    #[test]
    fn set_link_should_keep_known_files_when_the_path_stays_the_same() {
        let s = store();
        s.set_link("p", &plain_link("/a/main.typ")).unwrap();
        s.set_link_file("p", "ch1.typ", Some(b"x")).unwrap();
        s.set_link("p", &plain_link("/a/main.typ")).unwrap();
        assert_eq!(s.link_files("p").unwrap().len(), 1);
    }

    #[test]
    fn set_link_should_forget_known_files_when_the_page_moves_elsewhere() {
        let s = store();
        s.set_link("p", &plain_link("/a/main.typ")).unwrap();
        s.set_link_file("p", "ch1.typ", Some(b"x")).unwrap();
        s.set_link("p", &plain_link("/b/main.typ")).unwrap();
        assert_eq!(s.link_files("p").unwrap(), NO_FILES);
    }

    #[test]
    fn set_link_should_forget_known_files_of_the_page_losing_the_file() {
        let s = store();
        s.set_link("p", &plain_link("/a/main.typ")).unwrap();
        s.set_link_file("p", "ch1.typ", Some(b"x")).unwrap();
        s.set_link("q", &plain_link("/a/main.typ")).unwrap();
        assert_eq!(s.link_files("p").unwrap(), NO_FILES);
    }

    #[test]
    fn remove_link_should_forget_the_pages_known_files() {
        let s = store();
        s.set_link("p", &plain_link("/a/main.typ")).unwrap();
        s.set_link_file("p", "ch1.typ", Some(b"x")).unwrap();
        s.remove_link("p").unwrap();
        assert_eq!(s.link_files("p").unwrap(), NO_FILES);
    }

    #[test]
    fn set_link_should_replace_the_pages_previous_file() {
        let s = store();
        s.set_link(
            "p",
            &Link {
                path: "/a.typ".to_owned(),
                disk: None,
                saved: String::new(),
            },
        )
        .unwrap();
        s.set_link(
            "p",
            &Link {
                path: "/b.typ".to_owned(),
                disk: Some(b"x".to_vec()),
                saved: "s".to_owned(),
            },
        )
        .unwrap();
        assert_eq!(s.page_for_path("/a.typ").unwrap(), None);
    }

    #[test]
    fn open_should_keep_data_when_reopened() {
        let dir = std::env::temp_dir().join(format!("mycel-store-test-{}", std::process::id()));
        let path = dir.join("db.sqlite");
        Store::open(&path).unwrap().put_asset("k", b"x").unwrap();
        let again = Store::open(&path).unwrap().get_asset("k").unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(again, Some(b"x".to_vec()));
    }
}
