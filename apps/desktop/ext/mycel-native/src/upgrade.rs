//! Brings a workspace's stored data up to [`crate::schema::SCHEMA_VERSION`]
//! on this device, once, before it is opened (or erased).
//!
//! To schema 1, in an order that a crash anywhere can rerun:
//!
//! 1. Its documents get names with its id (`names.rs`): the first
//!    workspace's were `mycel-index` and `mycel-page-<id>`, the others'
//!    had the registry's `mycel-ws-<id>-` prefix.
//! 2. Its index: each page's entry becomes a map of its own fields; the
//!    `file` paths move to the links table (a path is one device's); the
//!    `plugins` and `allowedHosts` maps move to this device's grants and the
//!    `pageLinks` cache to this device's table (`device.rs`); `assetRefs`,
//!    which nothing reads, goes.
//! 3. Its pages: each `files` entry gets the asset's size (`{ key, size }`).
//!
//! The registry's `meta` row `workspace-schema:<id>` says how far a
//! workspace got. Moving grants out of the index happens only here, once:
//! after it, nothing in the index ever grants a host, whoever wrote it.
//! A document a newer Mycel wrote is left as it is.

use serde_json::Value;
use yrs::{Doc, Map as _, Out, ReadTxn as _, Transact as _};

use crate::device::{HOST, PLUGIN};
use crate::store::Store;
use crate::workspace::AssetRef;
use crate::{device, links, names, schema, ydoc};

/// The `meta` key holding how far workspace `workspace`'s data was brought.
fn done_key(workspace: &str) -> String {
    format!("workspace-schema:{workspace}")
}

/// Brings workspace `workspace`'s data in `store` up to the current schema,
/// unless that was done before.
///
/// # Errors
/// When the store can't be read or written; what was done so far stays,
/// and the next call goes on from there.
pub(crate) fn workspace(store: &Store, workspace: &str) -> Result<(), String> {
    let key = done_key(workspace);
    let done: u32 = store.meta(&key)?.and_then(|v| v.parse().ok()).unwrap_or(0);
    if done >= 1 {
        return Ok(());
    }
    if let Some(prefix) = crate::workspaces::legacy_prefix(store, workspace)? {
        rename_documents(store, workspace, &prefix)?;
    }
    upgrade_index(store, workspace)?;
    for name in store.names()? {
        if names::page_id(workspace, &name).is_some() {
            upgrade_page(store, &name)?;
        }
    }
    store.set_meta(&key, &schema::SCHEMA_VERSION.to_string())
}

/// Step 1: gives the documents named with `prefix` (the registry's) the
/// names of workspace `workspace`.
fn rename_documents(store: &Store, workspace: &str, prefix: &str) -> Result<(), String> {
    let mut renames = vec![(names::legacy_index(prefix), names::index(workspace))];
    for name in store.names()? {
        if let Some(page) = names::legacy_page(prefix, &name) {
            renames.push((name, names::page(workspace, &page)));
        }
    }
    store.rename_docs(&renames)
}

/// Step 2: the index.
fn upgrade_index(store: &Store, workspace: &str) -> Result<(), String> {
    let name = names::index(workspace);
    let index = store.load(&name)?;
    if schema::refusal(&index).is_some() {
        return Ok(());
    }
    let before = index.transact().snapshot();
    for (page, path) in crate::workspace::tree::upgrade_entries(&index) {
        if links::link(store, &page)?.is_none() {
            // The links table had no row for it (it always has, since the
            // Tauri app): the file as Mycel knows it is unknown, and the
            // page's source counts as what was saved, so nothing is lost.
            let saved = crate::workspace::page_source(&store.load(&names::page(workspace, &page))?).unwrap_or_default();
            links::set_link(store, &page, &links::Link { path, disk: None, saved })?;
        }
    }
    for (map, kind) in [("plugins", PLUGIN), ("allowedHosts", HOST)] {
        for (key, value) in take_map(&index, map) {
            device::grant(store, workspace, kind, &key, &value)?;
        }
    }
    for (page, targets) in take_map(&index, "pageLinks") {
        if let Ok(targets) = serde_json::from_value::<Vec<String>>(targets) {
            device::set_page_links(store, workspace, &page, &targets)?;
        }
    }
    take_map(&index, "assetRefs");
    schema::stamp(&index);
    crate::workspace::save(store, &name, &index, &before).map(drop)
}

/// Empties map `map` of `doc`; its entries as they were, as JSON.
fn take_map(doc: &Doc, map: &str) -> Vec<(String, Value)> {
    let entries: Vec<(String, Value)> = {
        let txn = doc.transact();
        let Some(entries) = txn.get_map(map) else {
            return Vec::new();
        };
        entries
            .iter(&txn)
            .map(|(key, value)| {
                let value = match value {
                    Out::Any(any) => ydoc::any_to_json(&any),
                    _ => Value::Null,
                };
                (key.to_owned(), value)
            })
            .collect()
    };
    if !entries.is_empty() {
        let entries = doc.get_or_insert_map(map);
        entries.clear(&mut doc.transact_mut());
    }
    entries
}

/// Step 3: page document `name`.
fn upgrade_page(store: &Store, name: &str) -> Result<(), String> {
    let doc = store.load(name)?;
    if schema::refusal(&doc).is_some() {
        return Ok(());
    }
    let before = doc.transact().snapshot();
    let bare: Vec<(String, AssetRef)> = {
        let txn = doc.transact();
        txn.get_map("files")
            .map(|files| {
                files
                    .iter(&txn)
                    .filter_map(|(path, value)| Some((path.to_owned(), AssetRef::read(&value)?)))
                    .filter(|(_, asset)| asset.size.is_none())
                    .collect()
            })
            .unwrap_or_default()
    };
    let mut sized = Vec::new();
    for (path, asset) in bare {
        // An asset this device doesn't have keeps its bare key: there is no
        // size to record, and a fetch of it has no limit to hold to.
        if let Some(size) = store.asset_size(&asset.key)? {
            let size = u64::try_from(size).unwrap_or(0);
            sized.push((path, AssetRef { size: Some(size), ..asset }));
        }
    }
    if !sized.is_empty() {
        let files = doc.get_or_insert_map("files");
        let mut txn = doc.transact_mut();
        for (path, asset) in sized {
            files.insert(&mut txn, path, asset.value());
        }
    }
    schema::stamp(&doc);
    crate::workspace::save(store, name, &doc, &before).map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use yrs::StateVector;

    /// Appends `doc` whole as document `name`, as the store writes a new one.
    fn put(store: &Store, name: &str, doc: &Doc) {
        let update = doc.transact().encode_state_as_update_v1(&StateVector::default());
        store.append(name, &update).unwrap();
    }

    /// An index entry as the store wrote them before schema 1: one plain
    /// object per page, rewritten whole by each change.
    fn legacy_entry(id: &str, title: &str, parent: Option<&str>, file: Option<&str>) -> Value {
        json!({
            "id": id, "kind": "page", "parentId": parent, "order": 1, "starred": false,
            "title": title, "titleSource": "manual", "file": file,
            "createdAt": 1, "updatedAt": 2, "futureField": "kept",
        })
    }

    /// A workspace as the store left it before schema 1, under `prefix`: an
    /// index with two pages (one an open file), a plugin, an allowed host,
    /// links and asset refs; page `a` with an image as a bare key.
    fn legacy_workspace(store: &Store, prefix: &str) -> String {
        let image = store.put_asset(b"png bytes").unwrap();
        let index = ydoc::new_doc();
        {
            let pages = index.get_or_insert_map("pages");
            let plugins = index.get_or_insert_map("plugins");
            let hosts = index.get_or_insert_map("allowedHosts");
            let links = index.get_or_insert_map("pageLinks");
            let refs = index.get_or_insert_map("assetRefs");
            let mut txn = index.transact_mut();
            pages.insert(&mut txn, "a", ydoc::json_to_any(&legacy_entry("a", "A", None, None)));
            pages.insert(&mut txn, "b", ydoc::json_to_any(&legacy_entry("b", "B", None, Some("/home/u/b.typ"))));
            let plugin = json!({ "spec": "@x/card:1.0.0", "hosts": ["api.example.com"] });
            plugins.insert(&mut txn, "@x/card:1.0.0", ydoc::json_to_any(&plugin));
            hosts.insert(&mut txn, "data.example.org", 5);
            links.insert(&mut txn, "a", ydoc::json_to_any(&json!(["b"])));
            refs.insert(&mut txn, "a", ydoc::json_to_any(&json!([image.clone()])));
        }
        put(store, &names::legacy_index(prefix), &index);
        for id in ["a", "b"] {
            let page = ydoc::new_doc();
            let fragment = page.get_or_insert_xml_fragment("default");
            ydoc::update_fragment(
                &mut page.transact_mut(),
                &fragment,
                &json!({ "type": "doc", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": id }] }] }),
            );
            if id == "a" {
                let files = page.get_or_insert_map("files");
                files.insert(&mut page.transact_mut(), "pic.png", image.as_str());
            }
            put(store, &format!("{prefix}mycel-page-{id}"), &page);
        }
        image
    }

    /// A registry holding workspace `id` with `prefix`, as main wrote it.
    fn register(store: &Store, id: &str, prefix: &str) {
        let registry = ydoc::new_doc();
        let entries = registry.get_or_insert_map("workspaces");
        let entry = json!({ "id": id, "name": "W", "prefix": prefix, "createdAt": 1 });
        entries.insert(&mut registry.transact_mut(), id, ydoc::json_to_any(&entry));
        put(store, "mycel-workspaces", &registry);
    }

    fn upgraded(prefix: &str) -> (Store, String) {
        let store = Store::in_memory();
        register(&store, "w1", prefix);
        let image = legacy_workspace(&store, prefix);
        workspace(&store, "w1").unwrap();
        (store, image)
    }

    #[test]
    fn upgrading_should_name_the_first_workspace_s_documents_by_its_id() {
        let (store, _) = upgraded("");
        let mut expected = vec![
            "mycel-workspaces".to_owned(),
            names::index("w1"),
            names::page("w1", "a"),
            names::page("w1", "b"),
        ];
        expected.sort();
        assert_eq!(store.names().unwrap(), expected);
    }

    #[test]
    fn a_database_from_before_workspaces_should_open_its_pages_in_the_first_workspace() {
        let store = Store::in_memory();
        legacy_workspace(&store, "");
        let dir = std::env::temp_dir().join(format!("mycel-upgrade-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let first = crate::workspaces::chosen(&store, &dir).unwrap();
        std::fs::remove_dir_all(&dir).ok();
        workspace(&store, &first.id).unwrap();
        let index = store.load(&names::index(&first.id)).unwrap();
        assert_eq!(crate::workspace::tree::entries(&index, &Default::default()).len(), 2);
        assert!(store.load("mycel-index").unwrap().transact().get_map("pages").is_none(), "nothing left behind");
    }

    #[test]
    fn upgrading_should_rename_a_prefixed_workspace_and_leave_the_others() {
        let store = Store::in_memory();
        register(&store, "w2", "mycel-ws-w2-");
        legacy_workspace(&store, "mycel-ws-w2-");
        store.append("mycel-index", b"\x00\x00").unwrap();
        workspace(&store, "w2").unwrap();
        let names = store.names().unwrap();
        assert!(names.contains(&names::page("w2", "a")), "{names:?}");
        assert!(names.contains(&"mycel-index".to_owned()), "another workspace's index stays");
    }

    #[test]
    fn upgrading_should_make_each_index_entry_a_map_without_its_path() {
        let (store, _) = upgraded("");
        let index = store.load(&names::index("w1")).unwrap();
        let txn = index.transact();
        let pages = txn.get_map("pages").unwrap();
        let Some(Out::YMap(entry)) = pages.get(&txn, "b") else {
            panic!("entry b isn't a map");
        };
        assert_eq!(entry.get(&txn, "title").map(|v| v.to_string(&txn)).as_deref(), Some("B"));
        assert!(entry.get(&txn, "file").is_none(), "the path left the index");
        assert!(entry.get(&txn, "futureField").is_some(), "unknown fields stay");
        assert_eq!(links::link(&store, "b").unwrap().map(|l| l.path).as_deref(), Some("/home/u/b.typ"));
    }

    #[test]
    fn upgrading_should_move_grants_and_links_to_the_device_and_drop_asset_refs() {
        let (store, _) = upgraded("");
        let index = store.load(&names::index("w1")).unwrap();
        let txn = index.transact();
        for map in ["plugins", "allowedHosts", "pageLinks", "assetRefs"] {
            assert!(txn.get_map(map).is_none_or(|m| m.len(&txn) == 0), "{map} is still in the index");
        }
        assert_eq!(device::grants(&store, "w1", PLUGIN).unwrap()[0].0, "@x/card:1.0.0");
        assert_eq!(device::grants(&store, "w1", HOST).unwrap()[0].0, "data.example.org");
        assert_eq!(device::page_links(&store, "w1").unwrap(), [("a".to_owned(), vec!["b".to_owned()])]);
        assert_eq!(schema::version_of(&index), schema::SCHEMA_VERSION);
    }

    #[test]
    fn upgrading_should_give_page_files_their_size_and_stamp_the_page() {
        let (store, image) = upgraded("");
        let page = store.load(&names::page("w1", "a")).unwrap();
        let txn = page.transact();
        let value = txn.get_map("files").unwrap().get(&txn, "pic.png").unwrap();
        assert_eq!(AssetRef::read(&value), Some(AssetRef { key: image, size: Some(9) }));
        assert_eq!(schema::version_of(&page), schema::SCHEMA_VERSION);
    }

    #[test]
    fn upgrading_should_run_once_so_later_index_grants_are_never_taken_in() {
        let (store, _) = upgraded("");
        // An older Mycel elsewhere writes a plugin into the shared index.
        let index = store.load(&names::index("w1")).unwrap();
        let before = index.transact().snapshot();
        let plugins = index.get_or_insert_map("plugins");
        let evil = json!({ "spec": "@x/evil:1.0.0", "hosts": ["evil.example"] });
        plugins.insert(&mut index.transact_mut(), "@x/evil:1.0.0", ydoc::json_to_any(&evil));
        crate::workspace::save(&store, &names::index("w1"), &index, &before).unwrap();
        workspace(&store, "w1").unwrap();
        assert_eq!(device::grants(&store, "w1", PLUGIN).unwrap().len(), 1, "only the plugin from before");
    }

    #[test]
    fn upgrading_should_leave_a_newer_schema_s_index_alone() {
        let store = Store::in_memory();
        register(&store, "w1", "");
        legacy_workspace(&store, "");
        let index = store.load("mycel-index").unwrap();
        let before = index.transact().snapshot();
        let map = index.get_or_insert_map("schema");
        map.insert(&mut index.transact_mut(), (schema::SCHEMA_VERSION + 1).to_string(), true);
        let update = index.transact().encode_state_as_update_v1(&before.state_map);
        store.append("mycel-index", &update).unwrap();
        workspace(&store, "w1").unwrap();
        let index = store.load(&names::index("w1")).unwrap();
        let txn = index.transact();
        assert!(txn.get_map("plugins").is_some_and(|m| m.len(&txn) == 1), "left as it was");
        assert!(device::grants(&store, "w1", PLUGIN).unwrap().is_empty());
    }
}
