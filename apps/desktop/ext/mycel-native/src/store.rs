//! The workspace's SQLite database: the Tauri app's `store.rs`, the same
//! schema and the same operations, so the file is the one it reads.
//!
//! A document is a list of Yjs updates in the order they were made. Loading
//! applies them all; a document with more than [`COMPACT_AFTER`] is then
//! replaced by one snapshot, as the web app's `native-store.ts` does.
//!
//! The database is `mycel.sqlite` in the app's data folder. This app took
//! over the Tauri desktop app's identifier (`dev.getmycel.mycel`), so it is
//! the same file the Tauri app kept.

use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

use rusqlite::{Connection, OptionalExtension, params};
use yrs::updates::decoder::Decode as _;
use yrs::{Doc, ReadTxn as _, StateVector, Transact as _, Update};

/// Schema migrations; `PRAGMA user_version` counts how many have run. The
/// Tauri app's, word for word.
const MIGRATIONS: &[&str] = &[
    "CREATE TABLE doc_updates (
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
    "CREATE TABLE link_files (
        page_id TEXT NOT NULL,
        rel TEXT NOT NULL,
        disk BLOB NOT NULL,
        PRIMARY KEY (page_id, rel)
    ) WITHOUT ROWID;",
    // What stays on this device when workspaces sync (`device.rs`): the
    // plugins installed and the hosts allowed, per workspace, and the cache
    // of which page links to which (derived from the pages, so never shared).
    "CREATE TABLE device_grants (
        workspace TEXT NOT NULL,
        kind TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (workspace, kind, key)
    ) WITHOUT ROWID;
    CREATE TABLE page_links (
        workspace TEXT NOT NULL,
        page_id TEXT NOT NULL,
        targets TEXT NOT NULL,
        PRIMARY KEY (workspace, page_id)
    ) WITHOUT ROWID;",
    // Synced workspaces' signed entries and snapshots (`sync_store.rs`), by
    // sync workspace id. `applied` is set once an entry's update is in its
    // document.
    "CREATE TABLE sync_entries (
        workspace BLOB NOT NULL,
        doc BLOB NOT NULL,
        author BLOB NOT NULL,
        seq INTEGER NOT NULL,
        data BLOB NOT NULL,
        applied INTEGER NOT NULL,
        PRIMARY KEY (workspace, doc, author, seq)
    ) WITHOUT ROWID;
    CREATE INDEX sync_entries_unapplied ON sync_entries (workspace, applied);
    CREATE TABLE sync_snapshots (
        workspace BLOB NOT NULL,
        doc BLOB NOT NULL,
        data BLOB NOT NULL,
        PRIMARY KEY (workspace, doc)
    ) WITHOUT ROWID;",
];

/// How long a write waits while the sync connection's is under way.
const BUSY_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

/// Loading a document with more updates than this compacts them into one
/// (the web app's `COMPACT_AFTER`).
const COMPACT_AFTER: usize = 64;

/// The SQLite database behind a mutex (one connection is plenty here).
pub(crate) struct Store(Mutex<Connection>);

impl Store {
    /// Opens (or creates) the database at `path`.
    pub(crate) fn open(path: &Path) -> Result<Self, String> {
        let error = |e: rusqlite::Error| format!("{}: {e}", path.display());
        if !path.exists()
            && let Some(dir) = path.parent()
        {
            std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        }
        let conn = Connection::open(path).map_err(error)?;
        conn.pragma_update(None, "journal_mode", "WAL")
            .map_err(error)?;
        conn.pragma_update(None, "synchronous", "NORMAL")
            .map_err(error)?;
        conn.busy_timeout(BUSY_TIMEOUT).map_err(error)?;
        Self::migrate(conn).map_err(error)
    }

    /// A database in memory, for tests.
    #[cfg(test)]
    pub(crate) fn in_memory() -> Self {
        Self::migrate(Connection::open_in_memory().unwrap()).unwrap()
    }

    fn migrate(mut conn: Connection) -> Result<Self, rusqlite::Error> {
        let version: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
        let tx = conn.transaction()?;
        for (version, sql) in (1_i64..).zip(MIGRATIONS).skip_while(|(v, _)| *v <= version) {
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", version)?;
        }
        tx.commit()?;
        Ok(Self(Mutex::new(conn)))
    }

    pub(crate) fn conn(&self) -> MutexGuard<'_, Connection> {
        // SQLite statements are atomic: the connection is fine after a panic.
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Every update of document `name`, oldest first, and the sequence
    /// number of the last one.
    fn updates(&self, name: &str) -> Result<(i64, Vec<Vec<u8>>), String> {
        let conn = self.conn();
        let mut stmt = conn
            .prepare_cached("SELECT seq, data FROM doc_updates WHERE name = ?1 ORDER BY seq")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([name], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, Vec<u8>>(1)?))
            })
            .map_err(|e| e.to_string())?;
        let mut last = 0;
        let mut updates = Vec::new();
        for row in rows {
            let (seq, data) = row.map_err(|e| e.to_string())?;
            last = seq;
            updates.push(data);
        }
        Ok((last, updates))
    }

    /// Document `name` loaded into a new document (empty when there is
    /// none), compacted when it has many updates.
    pub(crate) fn load(&self, name: &str) -> Result<Doc, String> {
        let doc = crate::ydoc::new_doc();
        let (last, updates) = self.updates(name)?;
        {
            let mut txn = doc.transact_mut();
            for data in &updates {
                let update = Update::decode_v1(data).map_err(|e| format!("{name}: {e}"))?;
                txn.apply_update(update)
                    .map_err(|e| format!("{name}: {e}"))?;
            }
        }
        if updates.len() > COMPACT_AFTER {
            let snapshot = doc
                .transact()
                .encode_state_as_update_v1(&StateVector::default());
            self.compact(name, last, &snapshot)?;
        }
        Ok(doc)
    }

    /// Adds an update to document `name`; when its workspace syncs, it is
    /// signed as this device's next entry first ([`crate::sync::record`]).
    pub(crate) fn append(&self, name: &str, update: &[u8]) -> Result<(), String> {
        crate::sync::record(name, update, || self.append_raw(name, update))
            .unwrap_or_else(|| self.append_raw(name, update))
    }

    /// Adds an update to document `name` without signing it: one another
    /// device made.
    pub(crate) fn append_raw(&self, name: &str, update: &[u8]) -> Result<(), String> {
        self.conn()
            .prepare_cached("INSERT INTO doc_updates (name, data) VALUES (?1, ?2)")
            .and_then(|mut stmt| stmt.execute(params![name, update]))
            .map(drop)
            .map_err(|e| e.to_string())
    }

    /// Deletes document `name`: all its updates (the Tauri app's
    /// `remove_doc`).
    pub(crate) fn remove(&self, name: &str) -> Result<(), String> {
        self.conn()
            .prepare_cached("DELETE FROM doc_updates WHERE name = ?1")
            .and_then(|mut stmt| stmt.execute([name]))
            .map(drop)
            .map_err(|e| e.to_string())
    }

    /// Replaces document `name`'s updates up to `through` with `snapshot`
    /// (which contains them); updates appended since stay after it.
    fn compact(&self, name: &str, through: i64, snapshot: &[u8]) -> Result<(), String> {
        let mut conn = self.conn();
        let run = |conn: &mut Connection| -> rusqlite::Result<()> {
            let tx = conn.transaction()?;
            tx.execute(
                "DELETE FROM doc_updates WHERE name = ?1 AND seq <= ?2",
                params![name, through],
            )?;
            // The snapshot takes the deleted rows' place: a sequence number
            // below every remaining one, so it still loads first.
            let first: Option<i64> = tx.query_row(
                "SELECT MIN(seq) FROM doc_updates WHERE name = ?1",
                [name],
                |row| row.get(0),
            )?;
            match first {
                Some(_) => tx.execute(
                    "INSERT INTO doc_updates (seq, name, data) VALUES (?1, ?2, ?3)",
                    params![through, name, snapshot],
                )?,
                None => tx.execute(
                    "INSERT INTO doc_updates (name, data) VALUES (?1, ?2)",
                    params![name, snapshot],
                )?,
            };
            tx.commit()
        };
        run(&mut conn).map_err(|e| e.to_string())
    }

    /// Renames stored documents, each `(from, to)`, in one transaction. A
    /// name that has no updates is skipped; renaming onto a name that has
    /// some is refused, so no document is merged into another.
    pub(crate) fn rename_docs(&self, renames: &[(String, String)]) -> Result<(), String> {
        let mut conn = self.conn();
        let run = |conn: &mut Connection| -> Result<(), String> {
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            for (from, to) in renames {
                let taken: bool = tx
                    .query_row("SELECT EXISTS (SELECT 1 FROM doc_updates WHERE name = ?1)", [to], |row| row.get(0))
                    .map_err(|e| e.to_string())?;
                if taken && from != to {
                    return Err(format!("can't rename {from} to {to}: {to} exists"));
                }
                tx.execute("UPDATE doc_updates SET name = ?2 WHERE name = ?1", params![from, to])
                    .map_err(|e| e.to_string())?;
            }
            tx.commit().map_err(|e| e.to_string())
        };
        run(&mut conn)
    }

    /// The value of `key` in the `meta` table, when it has one.
    pub(crate) fn meta(&self, key: &str) -> Result<Option<String>, String> {
        self.conn()
            .query_row("SELECT value FROM meta WHERE key = ?1", [key], |row| row.get(0))
            .optional()
            .map_err(|e| e.to_string())
    }

    /// Sets `key` to `value` in the `meta` table.
    pub(crate) fn set_meta(&self, key: &str, value: &str) -> Result<(), String> {
        self.conn()
            .execute(
                "INSERT INTO meta (key, value) VALUES (?1, ?2)
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )
            .map(drop)
            .map_err(|e| e.to_string())
    }

    /// The names of the stored documents.
    pub(crate) fn names(&self) -> Result<Vec<String>, String> {
        self.strings("SELECT DISTINCT name FROM doc_updates ORDER BY name")
    }

    /// The keys of the stored assets.
    pub(crate) fn asset_keys(&self) -> Result<Vec<String>, String> {
        self.strings("SELECT key FROM assets ORDER BY key")
    }

    /// The first column of every row `sql` selects, as text.
    #[expect(
        clippy::let_and_return,
        reason = "the statement must go before the connection guard"
    )]
    fn strings(&self, sql: &str) -> Result<Vec<String>, String> {
        let conn = self.conn();
        let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| row.get(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<String>, _>>()
            .map_err(|e| e.to_string());
        rows
    }

    /// The size in bytes of asset `key`, when there is one.
    pub(crate) fn asset_size(&self, key: &str) -> Result<Option<i64>, String> {
        self.conn()
            .query_row("SELECT length(data) FROM assets WHERE key = ?1", [key], |row| {
                row.get(0)
            })
            .optional()
            .map_err(|e| e.to_string())
    }

    /// Deletes asset `key` (the Tauri app's `store_asset_delete`).
    pub(crate) fn delete_asset(&self, key: &str) -> Result<(), String> {
        self.conn()
            .execute("DELETE FROM assets WHERE key = ?1", [key])
            .map(drop)
            .map_err(|e| e.to_string())
    }

    /// The bytes stored under asset `key`.
    pub(crate) fn asset(&self, key: &str) -> Result<Option<Vec<u8>>, String> {
        self.conn()
            .query_row("SELECT data FROM assets WHERE key = ?1", [key], |row| {
                row.get(0)
            })
            .optional()
            .map_err(|e| e.to_string())
    }

    /// Stores `data` under its content key (the SHA-256 of the bytes in
    /// lowercase hex, the web store's `assetKey`) and gives the key. The same
    /// bytes stored again are left as they are.
    pub(crate) fn put_asset(&self, data: &[u8]) -> Result<String, String> {
        use sha2::Digest as _;
        const HEX: &[u8; 16] = b"0123456789abcdef";
        let key: String = sha2::Sha256::digest(data)
            .iter()
            .flat_map(|byte| [HEX[usize::from(byte >> 4)], HEX[usize::from(byte & 15)]])
            .map(char::from)
            .collect();
        self.conn()
            .execute(
                "INSERT OR IGNORE INTO assets (key, data) VALUES (?1, ?2)",
                params![key, data],
            )
            .map_err(|e| e.to_string())?;
        Ok(key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use yrs::{GetString as _, Text as _};

    #[test]
    fn an_asset_should_be_keyed_by_the_sha256_of_its_bytes_and_read_back() {
        let store = Store::in_memory();
        let key = store.put_asset(b"abc").unwrap();
        assert_eq!(
            key,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(store.put_asset(b"abc").unwrap(), key);
        assert_eq!(store.asset(&key).unwrap().as_deref(), Some(&b"abc"[..]));
        assert_eq!(store.asset("missing").unwrap(), None);
    }

    #[test]
    fn renaming_a_document_should_move_its_updates_and_refuse_a_taken_name() {
        let store = Store::in_memory();
        store.append("a", b"\x00\x00").unwrap();
        store.append("b", b"\x00\x00").unwrap();
        store.rename_docs(&[("a".into(), "c".into()), ("gone".into(), "d".into())]).unwrap();
        assert_eq!(store.names().unwrap(), ["b", "c"]);
        assert!(store.rename_docs(&[("c".into(), "b".into())]).is_err());
        assert_eq!(store.names().unwrap(), ["b", "c"], "nothing moved");
    }

    #[test]
    fn a_meta_value_should_be_set_replaced_and_read_back() {
        let store = Store::in_memory();
        assert_eq!(store.meta("k").unwrap(), None);
        store.set_meta("k", "1").unwrap();
        store.set_meta("k", "2").unwrap();
        assert_eq!(store.meta("k").unwrap().as_deref(), Some("2"));
    }

    #[test]
    fn a_document_loads_from_its_updates_and_compacts_once_long() {
        let store = Store::in_memory();
        let doc = crate::ydoc::new_doc();
        let text = doc.get_or_insert_text("t");
        for i in 0..70 {
            let before = doc.transact().state_vector();
            text.push(&mut doc.transact_mut(), &i.to_string());
            store
                .append("d", &doc.transact().encode_state_as_update_v1(&before))
                .unwrap();
        }
        let loaded = store.load("d").unwrap();
        let expected = text.get_string(&doc.transact());
        let t = loaded.get_or_insert_text("t");
        assert_eq!(t.get_string(&loaded.transact()), expected);
        assert_eq!(store.updates("d").unwrap().1.len(), 1, "compacted");
        let again = store.load("d").unwrap();
        let t = again.get_or_insert_text("t");
        assert_eq!(t.get_string(&again.transact()), expected);
    }
}
