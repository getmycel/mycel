//! Which assets (blobs) a synced workspace's documents use, for the sync
//! connection: what to offer the server, what to ask it for, and which pages
//! to show again when one arrives.
//!
//! Reading every document is slow in a large workspace, so the uses are kept
//! per document and only the documents marked changed are read again
//! ([`Changed`]).

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;

use mycel_sync::BlobId;

use crate::store::Store;

/// Documents whose asset uses may have changed since the last read.
#[derive(Debug, Default)]
pub(crate) struct Changed {
    /// Read every document (a new connection).
    all: bool,
    names: BTreeSet<String>,
}

impl Changed {
    /// Marks every document.
    pub(crate) fn all(&mut self) {
        self.all = true;
    }

    /// Marks document `name` (its full store name).
    pub(crate) fn doc(&mut self, name: &str) {
        if !self.all && !self.names.contains(name) {
            self.names.insert(name.to_owned());
        }
    }

    fn is_empty(&self) -> bool {
        !self.all && self.names.is_empty()
    }
}

/// The asset uses of one workspace's documents.
pub(crate) struct Assets {
    /// A connection of its own, so reading never waits on the open
    /// workspace's lock.
    store: Store,
    workspace: String,
    prefix: String,
    /// Each document's assets, by its store name.
    uses: HashMap<String, HashSet<BlobId>>,
}

impl std::fmt::Debug for Assets {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Assets")
            .field("workspace", &self.workspace)
            .field("docs", &self.uses.len())
            .finish_non_exhaustive()
    }
}

impl Assets {
    /// Uses of app workspace `workspace` in the database at `database`, none
    /// read yet.
    pub(crate) fn open(database: &Path, workspace: &str) -> Result<Self, String> {
        Ok(Self::with_store(Store::open(database)?, workspace))
    }

    pub(crate) fn with_store(store: Store, workspace: &str) -> Self {
        Self {
            store,
            workspace: workspace.to_owned(),
            prefix: crate::names::workspace_prefix(workspace),
            uses: HashMap::new(),
        }
    }

    /// Reads the documents in `changed` again (and clears it). Returns the
    /// assets those documents use now.
    pub(crate) fn refresh(&mut self, changed: &mut Changed) -> Result<HashSet<BlobId>, String> {
        if changed.is_empty() {
            return Ok(HashSet::new());
        }
        let names: Vec<String> = if changed.all {
            self.uses.clear();
            self.store
                .names()?
                .into_iter()
                .filter(|name| name.starts_with(&self.prefix))
                .collect()
        } else {
            changed.names.iter().cloned().collect()
        };
        *changed = Changed::default();
        let mut now = HashSet::new();
        for name in names {
            let mut keys = HashSet::new();
            crate::workspace::asset_keys_of(&self.store.load(&name)?, &mut keys);
            let ids: HashSet<BlobId> = keys.iter().filter_map(|key| key.parse().ok()).collect();
            now.extend(&ids);
            if ids.is_empty() {
                self.uses.remove(&name);
            } else {
                self.uses.insert(name, ids);
            }
        }
        Ok(now)
    }

    /// Whether any document uses blob `id`.
    pub(crate) fn uses(&self, id: &BlobId) -> bool {
        self.uses.values().any(|ids| ids.contains(id))
    }

    /// Whether document `name` (its full store name) uses any of `ids`, as
    /// last read.
    pub(crate) fn used_by(&self, name: &str, ids: &[BlobId]) -> bool {
        self.uses
            .get(name)
            .is_some_and(|used| ids.iter().any(|id| used.contains(id)))
    }

    /// The ids of the pages that use any of `ids`.
    pub(crate) fn pages_using(&self, ids: &[BlobId]) -> Vec<String> {
        let mut pages: Vec<String> = self
            .uses
            .iter()
            .filter(|(_, used)| ids.iter().any(|id| used.contains(id)))
            .filter_map(|(name, _)| crate::names::page_id(&self.workspace, name))
            .collect();
        pages.sort();
        pages
    }
}

#[cfg(test)]
mod tests {
    use yrs::{Map as _, ReadTxn as _, Transact as _};

    use super::*;

    fn write(store: &Store, name: &str, key: &str, value: &str) {
        let doc = store.load(name).unwrap();
        let before = doc.transact().state_vector();
        doc.get_or_insert_map("files")
            .insert(&mut doc.transact_mut(), key, value);
        let update = doc.transact().encode_state_as_update_v1(&before);
        store.append_raw(name, &update).unwrap();
    }

    #[test]
    fn uses_should_follow_changed_documents_only() {
        let dir = tempfile::tempdir().unwrap();
        let database = dir.path().join("app.sqlite");
        let store = Store::open(&database).unwrap();
        let photo = BlobId::of(b"photo");
        let font = BlobId::of(b"font");
        let page = crate::names::page("w", "p1");
        write(&store, &page, "a.png", &format!("asset:{photo}"));
        write(&store, &crate::names::index("w"), "f", &font.to_string());
        write(
            &store,
            &crate::names::page("other", "p9"),
            "b.png",
            &BlobId::of(b"x").to_string(),
        );

        let mut assets = Assets::open(&database, "w").unwrap();
        let mut changed = Changed::default();
        assert_eq!(
            assets.refresh(&mut changed).unwrap(),
            HashSet::new(),
            "nothing marked"
        );
        changed.all();
        assert_eq!(
            assets.refresh(&mut changed).unwrap(),
            HashSet::from([photo, font])
        );
        assert!(assets.uses(&photo) && assets.uses(&font));
        assert_eq!(assets.pages_using(&[photo]), ["p1"]);
        assert_eq!(
            assets.pages_using(&[font]),
            Vec::<String>::new(),
            "the index isn't a page"
        );

        // The page drops the photo for another.
        let other = BlobId::of(b"other");
        write(&store, &page, "a.png", &other.to_string());
        changed.doc(&page);
        assert_eq!(
            assets.refresh(&mut changed).unwrap(),
            HashSet::from([other])
        );
        assert!(!assets.uses(&photo));
        assert!(assets.uses(&other) && assets.uses(&font));
    }

    #[test]
    fn used_by_should_answer_for_the_named_document_only() {
        let dir = tempfile::tempdir().unwrap();
        let database = dir.path().join("app.sqlite");
        let store = Store::open(&database).unwrap();
        let photo = BlobId::of(b"photo");
        let font = BlobId::of(b"font");
        let index = crate::names::index("w");
        write(
            &store,
            &crate::names::page("w", "p1"),
            "a.png",
            &photo.to_string(),
        );
        write(&store, &index, "f", &font.to_string());

        let mut assets = Assets::open(&database, "w").unwrap();
        let mut changed = Changed::default();
        changed.all();
        assets.refresh(&mut changed).unwrap();
        assert!(assets.used_by(&index, &[photo, font]));
        assert!(
            !assets.used_by(&index, &[photo]),
            "the page's, not the index's"
        );
        assert!(!assets.used_by(&crate::names::index("other"), &[font]));
    }
}
