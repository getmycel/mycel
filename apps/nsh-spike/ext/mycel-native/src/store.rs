//! The workspace's SQLite database: the Tauri app's `store.rs`, the same
//! schema and the same operations, so the file is the one it reads.
//!
//! A document is a list of Yjs updates in the order they were made. Loading
//! applies them all; a document with more than [`COMPACT_AFTER`] is then
//! replaced by one snapshot, as the web app's `native-store.ts` does.
//!
//! This app keeps a database of its own (`mycel.sqlite` in its data folder),
//! made on first run as a copy of the desktop app's: until the two apps
//! write each other's pages correctly in every case, the desktop app's
//! workspace is only read.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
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
];

/// Loading a document with more updates than this compacts them into one
/// (the web app's `COMPACT_AFTER`).
const COMPACT_AFTER: usize = 64;

/// The desktop app's identifiers, newest first. Its folders were named
/// after `eu.snoozyman.mycel` before; it moves them to the new name when it
/// starts (main's `migrate.rs`), so a Linux install that never ran a newer
/// build still has only the old one. This app reads it there and moves
/// nothing.
const DESKTOP_IDS: [&str; 2] = ["dev.getmycel.mycel", "eu.snoozyman.mycel"];

/// The desktop app's database (Tauri's `app_data_dir`), next to this app's
/// data folder: under its identifier, else under its old one.
pub(crate) fn desktop_database(own_data_dir: &Path) -> Option<PathBuf> {
    let base = own_data_dir.parent()?;
    DESKTOP_IDS
        .iter()
        .map(|id| base.join(id).join("mycel.sqlite"))
        .find(|path| path.is_file())
}

/// The SQLite database behind a mutex (one connection is plenty here).
pub(crate) struct Store(Mutex<Connection>);

impl Store {
    /// Opens (or creates) the database at `path`. A new one starts as a
    /// copy of `seed`, made by SQLite (`VACUUM INTO`), so the copy has what
    /// `seed`'s write-ahead log holds too.
    pub(crate) fn open(path: &Path, seed: Option<&Path>) -> Result<Self, String> {
        let error = |e: rusqlite::Error| format!("{}: {e}", path.display());
        if !path.exists() {
            if let Some(dir) = path.parent() {
                std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
            }
            if let Some(seed) = seed {
                let from = Connection::open_with_flags(seed, OpenFlags::SQLITE_OPEN_READ_ONLY)
                    .map_err(|e| format!("{}: {e}", seed.display()))?;
                from.execute("VACUUM INTO ?1", [path.to_string_lossy()])
                    .map_err(|e| format!("copying {}: {e}", seed.display()))?;
            }
        }
        let conn = Connection::open(path).map_err(error)?;
        conn.pragma_update(None, "journal_mode", "WAL")
            .map_err(error)?;
        conn.pragma_update(None, "synchronous", "NORMAL")
            .map_err(error)?;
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

    /// Adds an update to document `name`.
    pub(crate) fn append(&self, name: &str, update: &[u8]) -> Result<(), String> {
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

    #[test]
    fn a_new_database_starts_as_a_copy_of_the_seed() {
        let dir = std::env::temp_dir().join(format!("mycel-store-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let seed = dir.join("seed.sqlite");
        Store::open(&seed, None).unwrap().append("d", b"x").unwrap();
        let copy = Store::open(&dir.join("own/mycel.sqlite"), Some(&seed)).unwrap();
        assert_eq!(copy.updates("d").unwrap().1, [b"x".to_vec()]);
    }

    #[test]
    fn the_desktop_database_should_be_found_under_its_identifier_else_its_old_one() {
        let base = std::env::temp_dir().join(format!("mycel-native-ids-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let own = base.join("dev.getmycel.mycelnsh");
        assert_eq!(desktop_database(&own), None);
        let place = |id: &str| {
            let dir = base.join(id);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("mycel.sqlite"), b"").unwrap();
            dir.join("mycel.sqlite")
        };
        let old = place("eu.snoozyman.mycel");
        assert_eq!(desktop_database(&own), Some(old));
        let new = place("dev.getmycel.mycel");
        assert_eq!(desktop_database(&own), Some(new));
        let _ = std::fs::remove_dir_all(&base);
    }
}
