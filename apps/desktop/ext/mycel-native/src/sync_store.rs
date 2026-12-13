//! A synced workspace's entries and snapshots on this device: the
//! [`mycel_sync::Store`] the sync connection works on, kept in the app's
//! database (`sync_entries`, `sync_snapshots`) through a connection of its
//! own.
//!
//! An entry is the truth about an edit, and the workspace's documents
//! (`doc_updates`) follow it: each entry row has an `applied` flag, set once
//! its payload is in its document. An entry not applied yet is one whose
//! write was cut short, or a page's the index doesn't name yet; applying a
//! Yjs update twice changes nothing, so applying again is always safe.
//!
//! Its blobs ([`BlobStore`]) are the app's assets (`assets`), which every
//! workspace on the device shares: an asset's key is its blob id in hex.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use mycel_sync::{
    Accepted, BlobId, BlobStore, DocId, DocLog, Entry, Missing, Rejected, Snapshot,
    SnapshotOutcome, Store, Vector, VectorDigest, WorkspaceId,
};
use rusqlite::{Connection, OptionalExtension as _, params};

/// How long a write waits for the app's own connection to finish one.
const BUSY_TIMEOUT: Duration = Duration::from_secs(5);

/// Why the sync store failed.
#[derive(Debug, thiserror::Error)]
pub(crate) enum SyncStoreError {
    #[error("sync store: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("sync store: {0}")]
    Entry(#[from] mycel_sync::EntryError),
    #[error("sync store holds data that doesn't chain: {0}")]
    Corrupt(String),
}

/// One workspace's entries and snapshots.
pub(crate) struct SyncStore {
    conn: Connection,
    workspace: WorkspaceId,
    logs: BTreeMap<DocId, DocLog>,
}

impl std::fmt::Debug for SyncStore {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SyncStore")
            .field("workspace", &self.workspace)
            .field("docs", &self.logs.len())
            .finish_non_exhaustive()
    }
}

impl SyncStore {
    /// Opens workspace `workspace`'s entries in the app's database at `path`
    /// (its tables made by the app's migrations).
    pub(crate) fn open(path: &Path, workspace: WorkspaceId) -> Result<Self, SyncStoreError> {
        Self::with_connection(Connection::open(path)?, workspace)
    }

    pub(crate) fn with_connection(
        conn: Connection,
        workspace: WorkspaceId,
    ) -> Result<Self, SyncStoreError> {
        conn.busy_timeout(BUSY_TIMEOUT)?;
        let mut store = Self {
            conn,
            workspace,
            logs: BTreeMap::new(),
        };
        let docs: Vec<Vec<u8>> = {
            let mut stmt = store.conn.prepare(
                "SELECT doc FROM sync_snapshots WHERE workspace = ?1
                 UNION SELECT DISTINCT doc FROM sync_entries WHERE workspace = ?1",
            )?;
            let rows = stmt.query_map([workspace.as_bytes()], |row| row.get(0))?;
            rows.collect::<Result<_, _>>()?
        };
        for doc in docs {
            let doc = doc_id(&doc)?;
            store.reload_doc(doc)?;
        }
        Ok(store)
    }

    /// The entries of this workspace not yet in their documents, oldest
    /// first per chain.
    pub(crate) fn unapplied(&self) -> Result<Vec<Entry>, SyncStoreError> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT data FROM sync_entries WHERE workspace = ?1 AND applied = 0
             ORDER BY doc, author, seq",
        )?;
        let rows = stmt.query_map([self.workspace.as_bytes()], |row| row.get::<_, Vec<u8>>(0))?;
        rows.map(|data| Ok(Entry::decode(&data?)?)).collect()
    }

    /// Every payload held for document `doc`: its snapshot's, then its
    /// entries'.
    pub(crate) fn payloads(&self, doc: DocId) -> Result<Vec<Vec<u8>>, SyncStoreError> {
        let mut payloads = Vec::new();
        let snapshot: Option<Vec<u8>> = self
            .conn
            .query_row(
                "SELECT data FROM sync_snapshots WHERE workspace = ?1 AND doc = ?2",
                params![self.workspace.as_bytes(), doc.as_bytes()],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(data) = snapshot {
            payloads.push(Snapshot::decode(&data)?.payload().to_vec());
        }
        let mut stmt = self.conn.prepare_cached(
            "SELECT data FROM sync_entries WHERE workspace = ?1 AND doc = ?2 ORDER BY author, seq",
        )?;
        let rows = stmt.query_map(params![self.workspace.as_bytes(), doc.as_bytes()], |row| {
            row.get::<_, Vec<u8>>(0)
        })?;
        for data in rows {
            payloads.push(Entry::decode(&data?)?.payload().to_vec());
        }
        Ok(payloads)
    }

    /// Notes that `entry`'s payload is in its document.
    pub(crate) fn mark_applied(&self, entry: &Entry) -> Result<(), SyncStoreError> {
        let header = entry.header();
        self.conn
            .prepare_cached(
                "UPDATE sync_entries SET applied = 1
                 WHERE workspace = ?1 AND doc = ?2 AND author = ?3 AND seq = ?4",
            )?
            .execute(params![
                self.workspace.as_bytes(),
                header.doc.as_bytes(),
                header.author.as_bytes(),
                seq_column(header.seq)?
            ])?;
        Ok(())
    }

    /// Adds `entry`, which this device wrote, as applied or not.
    pub(crate) fn add_own(
        &mut self,
        entry: Entry,
        applied: bool,
    ) -> Result<Result<Accepted, Rejected>, SyncStoreError> {
        self.insert(entry, applied)
    }

    fn insert(
        &mut self,
        entry: Entry,
        applied: bool,
    ) -> Result<Result<Accepted, Rejected>, SyncStoreError> {
        let header = entry.header();
        let (doc, author, seq) = (header.doc, header.author, seq_column(header.seq)?);
        let data = entry.encode();
        let workspace = self.workspace;
        let log = self
            .logs
            .entry(doc)
            .or_insert_with(|| DocLog::new(workspace, doc));
        let result = log.accept(entry);
        if result == Ok(Accepted::Appended) {
            // Keep memory and disk in step: undo the append if the write fails.
            let written = self
                .conn
                .prepare_cached(
                    "INSERT INTO sync_entries (workspace, doc, author, seq, data, applied)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                )
                .and_then(|mut stmt| {
                    stmt.execute(params![
                        workspace.as_bytes(),
                        doc.as_bytes(),
                        author.as_bytes(),
                        seq,
                        data,
                        applied
                    ])
                });
            if let Err(error) = written {
                self.reload_doc(doc)?;
                return Err(error.into());
            }
        } else if self
            .logs
            .get(&doc)
            .is_some_and(|log| log.vector().is_empty())
        {
            self.logs.remove(&doc);
        }
        Ok(result)
    }

    /// Rebuilds one document's log from disk.
    fn reload_doc(&mut self, doc: DocId) -> Result<(), SyncStoreError> {
        self.logs.remove(&doc);
        let mut log = DocLog::new(self.workspace, doc);
        let snapshot: Option<Vec<u8>> = self
            .conn
            .query_row(
                "SELECT data FROM sync_snapshots WHERE workspace = ?1 AND doc = ?2",
                params![self.workspace.as_bytes(), doc.as_bytes()],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(data) = snapshot {
            log.apply_snapshot(Snapshot::decode(&data)?)
                .map_err(|rejected| SyncStoreError::Corrupt(rejected.to_string()))?;
        }
        let mut stmt = self.conn.prepare_cached(
            "SELECT data FROM sync_entries WHERE workspace = ?1 AND doc = ?2 ORDER BY author, seq",
        )?;
        let rows = stmt.query_map(params![self.workspace.as_bytes(), doc.as_bytes()], |row| {
            row.get::<_, Vec<u8>>(0)
        })?;
        for data in rows {
            log.accept(Entry::decode(&data?)?)
                .map_err(|rejected| SyncStoreError::Corrupt(rejected.to_string()))?;
        }
        drop(stmt);
        if !log.vector().is_empty() {
            self.logs.insert(doc, log);
        }
        Ok(())
    }
}

impl BlobStore for SyncStore {
    type Error = SyncStoreError;

    fn has_blob(&self, id: &BlobId) -> Result<bool, SyncStoreError> {
        let found = self
            .conn
            .query_row(
                "SELECT 1 FROM assets WHERE key = ?1",
                [id.to_string()],
                |_| Ok(()),
            )
            .optional()?;
        Ok(found.is_some())
    }

    fn blob(&self, id: &BlobId) -> Result<Option<Vec<u8>>, SyncStoreError> {
        Ok(self
            .conn
            .query_row(
                "SELECT data FROM assets WHERE key = ?1",
                [id.to_string()],
                |row| row.get(0),
            )
            .optional()?)
    }

    fn put_blob(&mut self, id: &BlobId, data: &[u8]) -> Result<(), SyncStoreError> {
        self.conn.execute(
            "INSERT OR IGNORE INTO assets (key, data) VALUES (?1, ?2)",
            params![id.to_string(), data],
        )?;
        Ok(())
    }
}

impl Store for SyncStore {
    type Error = SyncStoreError;

    fn workspace(&self) -> WorkspaceId {
        self.workspace
    }

    fn summary(&self) -> Result<Vec<(DocId, VectorDigest)>, SyncStoreError> {
        Ok(self
            .logs
            .iter()
            .map(|(doc, log)| (*doc, log.vector().digest()))
            .collect())
    }

    fn vector(&self, doc: DocId) -> Result<Vector, SyncStoreError> {
        Ok(self.logs.get(&doc).map_or_else(Vector::new, DocLog::vector))
    }

    fn accept(&mut self, entry: Entry) -> Result<Result<Accepted, Rejected>, SyncStoreError> {
        // Another device's entry: applied by the host once it's told.
        self.insert(entry, false)
    }

    fn apply_snapshot(
        &mut self,
        snapshot: Snapshot,
    ) -> Result<Result<SnapshotOutcome, Rejected>, SyncStoreError> {
        let doc = snapshot.doc();
        let data = snapshot.encode();
        let frontier = snapshot.frontier().clone();
        let workspace = self.workspace;
        let log = self
            .logs
            .entry(doc)
            .or_insert_with(|| DocLog::new(workspace, doc));
        let result = log.apply_snapshot(snapshot);
        if result == Ok(SnapshotOutcome::Adopted) {
            let write = || -> Result<(), SyncStoreError> {
                let tx = self.conn.unchecked_transaction()?;
                tx.execute(
                    "INSERT OR REPLACE INTO sync_snapshots (workspace, doc, data) VALUES (?1, ?2, ?3)",
                    params![workspace.as_bytes(), doc.as_bytes(), data],
                )?;
                for (author, head) in frontier.iter() {
                    tx.execute(
                        "DELETE FROM sync_entries
                         WHERE workspace = ?1 AND doc = ?2 AND author = ?3 AND seq <= ?4",
                        params![
                            workspace.as_bytes(),
                            doc.as_bytes(),
                            author.as_bytes(),
                            seq_column(head.seq)?
                        ],
                    )?;
                }
                tx.commit()?;
                Ok(())
            };
            if let Err(error) = write() {
                self.reload_doc(doc)?;
                return Err(error);
            }
        } else if self
            .logs
            .get(&doc)
            .is_some_and(|log| log.vector().is_empty())
        {
            self.logs.remove(&doc);
        }
        Ok(result)
    }

    fn missing(&self, doc: DocId, theirs: &Vector) -> Result<Missing, SyncStoreError> {
        Ok(self
            .logs
            .get(&doc)
            .map_or_else(Missing::default, |log| log.missing(theirs)))
    }
}

/// Forgets every entry and snapshot of sync workspace `workspace` in the
/// database `conn` is open on (sync turned off, or the workspace deleted).
pub(crate) fn erase(conn: &Connection, workspace: &WorkspaceId) -> Result<(), rusqlite::Error> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "DELETE FROM sync_entries WHERE workspace = ?1",
        [workspace.as_bytes()],
    )?;
    tx.execute(
        "DELETE FROM sync_snapshots WHERE workspace = ?1",
        [workspace.as_bytes()],
    )?;
    tx.commit()
}

/// A seq as SQLite's signed integer.
fn seq_column(seq: u64) -> Result<i64, SyncStoreError> {
    i64::try_from(seq).map_err(|_| SyncStoreError::Corrupt(format!("seq {seq} is out of range")))
}

fn doc_id(bytes: &[u8]) -> Result<DocId, SyncStoreError> {
    bytes
        .try_into()
        .map(DocId::from_bytes)
        .map_err(|_| SyncStoreError::Corrupt(format!("a doc id of {} bytes", bytes.len())))
}

#[cfg(test)]
mod tests {
    use mycel_sync::{DeviceKey, PayloadKind, WorkspaceNonce};

    use super::*;

    fn entry(
        key: &DeviceKey,
        workspace: WorkspaceId,
        doc: DocId,
        seq: u64,
        prev: Option<&Entry>,
    ) -> Entry {
        Entry::sign(
            key,
            workspace,
            doc,
            0,
            seq,
            prev.map(Entry::id),
            PayloadKind::YJS_UPDATE,
            vec![u8::try_from(seq).unwrap()],
        )
        .unwrap()
    }

    #[test]
    fn entries_should_survive_a_reopen_and_track_what_is_applied() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mycel.sqlite");
        drop(crate::store::Store::open(&path).unwrap());
        let key = DeviceKey::from_seed(&[1; 32]);
        let workspace = WorkspaceId::new(&key.author(), &WorkspaceNonce::from_bytes([2; 16]));
        let doc = DocId::from_bytes([3; 16]);

        let mut store = SyncStore::open(&path, workspace).unwrap();
        let one = entry(&key, workspace, doc, 1, None);
        let two = entry(&key, workspace, doc, 2, Some(&one));
        assert_eq!(
            store.add_own(one.clone(), true).unwrap(),
            Ok(Accepted::Appended)
        );
        assert_eq!(store.accept(two.clone()).unwrap(), Ok(Accepted::Appended));
        assert_eq!(store.accept(two.clone()).unwrap(), Ok(Accepted::Duplicate));
        let vector = store.vector(doc).unwrap();
        drop(store);

        let store = SyncStore::open(&path, workspace).unwrap();
        assert_eq!(store.vector(doc).unwrap(), vector);
        assert_eq!(store.unapplied().unwrap(), std::slice::from_ref(&two));
        store.mark_applied(&two).unwrap();
        assert_eq!(store.unapplied().unwrap(), []);

        // Another workspace in the same database sees none of it.
        let other = SyncStore::open(&path, WorkspaceId::from_bytes([9; 32])).unwrap();
        assert_eq!(other.summary().unwrap(), []);
    }

    #[test]
    fn a_gap_should_be_refused_without_keeping_an_empty_log() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mycel.sqlite");
        drop(crate::store::Store::open(&path).unwrap());
        let key = DeviceKey::from_seed(&[1; 32]);
        let workspace = WorkspaceId::from_bytes([1; 32]);
        let doc = DocId::from_bytes([3; 16]);
        let mut store = SyncStore::open(&path, workspace).unwrap();
        let one = entry(&key, workspace, doc, 1, None);
        let two = entry(&key, workspace, doc, 2, Some(&one));
        assert!(matches!(
            store.accept(two).unwrap(),
            Err(Rejected::Gap { .. })
        ));
        assert_eq!(store.summary().unwrap(), []);
    }

    #[test]
    fn blobs_should_be_the_app_s_assets() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mycel.sqlite");
        let app = crate::store::Store::open(&path).unwrap();
        let mut store = SyncStore::open(&path, WorkspaceId::from_bytes([1; 32])).unwrap();

        // An asset the app stored is a blob under its key.
        let key = app.put_asset(b"png").unwrap();
        let id: BlobId = key.parse().unwrap();
        assert_eq!(id, BlobId::of(b"png"));
        assert!(store.has_blob(&id).unwrap());
        assert_eq!(store.blob(&id).unwrap(), Some(b"png".to_vec()));

        // A blob that arrives is an asset the app reads.
        let font = BlobId::of(b"font");
        assert!(!store.has_blob(&font).unwrap());
        store.put_blob(&font, b"font").unwrap();
        store.put_blob(&font, b"font").unwrap();
        assert_eq!(
            app.asset(&font.to_string()).unwrap(),
            Some(b"font".to_vec())
        );
    }
}
