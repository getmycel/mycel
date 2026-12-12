//! The schema version of a workspace's documents (its pages and its index),
//! so an older Mycel never writes away what a newer one stored.
//!
//! Each document records the versions that wrote it in its `schema` map, one
//! key per version (`"1": true`). Its version is the highest key. A map of
//! keys, not one value, so two writers stamping different versions at the
//! same time both stay: a single value would be last-writer-wins, and could
//! go back down. A document with no `schema` map is version 0 (before this
//! existed).
//!
//! A document newer than [`SCHEMA_VERSION`] opens read-only: the editor isn't
//! bound to it and nothing is written to it. The sync protocol's `Hello` and
//! its snapshots carry the same constant.

use yrs::{Any, Doc, Map as _, ReadTxn as _, Transact as _};

/// The schema version this Mycel reads and writes.
///
/// - 1: the index's page entries are nested maps; device permissions,
///   linked files' paths and page links live on the device; a page's
///   `files` hold `{ key, size }`; documents are named by workspace id.
pub(crate) const SCHEMA_VERSION: u32 = 1;

/// The name of the map holding a document's versions.
const SCHEMA_MAP: &str = "schema";

/// The schema version of `doc`: the highest one that wrote it, 0 when none
/// recorded one.
pub(crate) fn version_of(doc: &Doc) -> u32 {
    let txn = doc.transact();
    txn.get_map(SCHEMA_MAP)
        .map(|map| {
            map.keys(&txn)
                .filter_map(|key| key.parse::<u32>().ok())
                .max()
                .unwrap_or(0)
        })
        .unwrap_or(0)
}

/// Why `doc` mustn't be written by this Mycel, when it mustn't: a newer
/// Mycel wrote it.
pub(crate) fn refusal(doc: &Doc) -> Option<String> {
    let version = version_of(doc);
    (version > SCHEMA_VERSION).then(|| {
        format!(
            "a newer Mycel wrote this (schema {version}, this one reads {SCHEMA_VERSION}); update Mycel to change it"
        )
    })
}

/// Errors with [`refusal`] when `doc` mustn't be written.
///
/// # Errors
/// When a newer Mycel wrote `doc`.
pub(crate) fn check_writable(doc: &Doc) -> Result<(), String> {
    refusal(doc).map_or(Ok(()), Err)
}

/// Records in `doc` that [`SCHEMA_VERSION`] wrote it, unless it says so
/// already.
pub(crate) fn stamp(doc: &Doc) {
    let key = SCHEMA_VERSION.to_string();
    let present = {
        let txn = doc.transact();
        txn.get_map(SCHEMA_MAP).is_some_and(|map| map.contains_key(&txn, &key))
    };
    if !present {
        let map = doc.get_or_insert_map(SCHEMA_MAP);
        map.insert(&mut doc.transact_mut(), key, Any::Bool(true));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use yrs::updates::decoder::Decode as _;
    use yrs::{StateVector, Update};

    fn with_version(version: u32) -> Doc {
        let doc = crate::ydoc::new_doc();
        let map = doc.get_or_insert_map(SCHEMA_MAP);
        map.insert(&mut doc.transact_mut(), version.to_string(), true);
        doc
    }

    #[test]
    fn a_document_without_a_schema_should_be_version_zero_and_writable() {
        let doc = crate::ydoc::new_doc();
        assert_eq!(version_of(&doc), 0);
        assert!(check_writable(&doc).is_ok());
    }

    #[test]
    fn a_document_from_a_newer_mycel_should_be_refused() {
        let doc = with_version(SCHEMA_VERSION + 1);
        assert!(check_writable(&doc).is_err());
        assert!(check_writable(&with_version(SCHEMA_VERSION)).is_ok());
    }

    #[test]
    fn stamping_should_not_lower_a_version_written_at_the_same_time() {
        let ours = crate::ydoc::new_doc();
        stamp(&ours);
        let theirs = with_version(SCHEMA_VERSION + 1);
        for (from, to) in [(&theirs, &ours), (&ours, &theirs)] {
            let update = from.transact().encode_state_as_update_v1(&StateVector::default());
            to.transact_mut().apply_update(Update::decode_v1(&update).unwrap()).unwrap();
        }
        assert_eq!(version_of(&ours), SCHEMA_VERSION + 1);
        assert_eq!(version_of(&theirs), SCHEMA_VERSION + 1);
    }

    #[test]
    fn stamping_twice_should_write_once() {
        let doc = crate::ydoc::new_doc();
        stamp(&doc);
        let before = doc.transact().snapshot();
        stamp(&doc);
        assert_eq!(doc.transact().snapshot(), before);
        assert_eq!(version_of(&doc), SCHEMA_VERSION);
    }
}
