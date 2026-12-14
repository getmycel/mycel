//! The workspace: Mycel's pages, as the web and desktop apps keep them
//! (`packages/store`): an index document whose `pages` map lists every page
//! and folder, each a map of its own fields, and a Yjs document per page
//! holding its blocks (`default`), its document attributes (`attrs`: the
//! template), its binary files (`files`: path → `{ key, size }` of an asset)
//! and its text files (`sources`: path → text or blocks). The documents are
//! named by workspace id (`names.rs`) and carry their schema version
//! (`schema.rs`); `upgrade.rs` brings data from before that up to date.
//!
//! What only this device should know stays out of the documents, which will
//! sync: where an open-file page's file is (`links.rs`), the plugins and
//! hosts granted, and which page links to which (`device.rs`).
//!
//! The editor gets a page's blocks straight from Yjs, and its edits go back
//! the same way (`ydoc`), never through Typst. A page whose blocks the
//! editor doesn't give back unchanged ([`Pages::check`]) opens read-only, so
//! nothing the editor can't show is written away.

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use nsh_core::prelude::*;
use serde_json::{Map as JsonMap, Value};
use yrs::updates::decoder::Decode as _;
use yrs::{
    Any, Doc, GetString as _, Map as _, Out, ReadTxn as _, Snapshot, StateVector, Transact as _,
    Update,
};

use crate::links;
use crate::store::Store;
use crate::ydoc;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The open workspace: the database, the workspace's registry entry and its
/// index, opened on first use.
pub(crate) struct Opened {
    store: Store,
    /// The workspace's registry entry ([`crate::workspaces`]): its id names
    /// its documents.
    entry: crate::workspaces::WorkspaceEntry,
    index: Doc,
    /// The pages opened, by id: their documents and whether edits are
    /// written to them.
    pages: HashMap<String, (Doc, bool)>,
    /// The engine each open page was given to, by page id: its file
    /// changes reach that engine.
    engines: HashMap<String, u32>,
}

impl Opened {
    /// Opens workspace `entry` of `store`: brought up to date
    /// ([`crate::upgrade`]), its index read now.
    pub(crate) fn new(store: Store, entry: crate::workspaces::WorkspaceEntry) -> Result<Self, String> {
        crate::upgrade::workspace(&store, &entry.id)?;
        let index = store.load(&crate::names::index(&entry.id))?;
        Ok(Self {
            store,
            entry,
            index,
            pages: HashMap::new(),
            engines: HashMap::new(),
        })
    }

    /// The name of page `id`'s document in this workspace.
    fn page_name(&self, id: &str) -> String {
        crate::names::page(&self.entry.id, id)
    }

    /// Where each of this device's open-file pages' file is, by page id.
    fn files(&self) -> Result<HashMap<String, String>, String> {
        links::paths(&self.store)
    }
}

/// The open workspace, shared with the calls working on it.
pub(crate) type Handle = Arc<Mutex<Opened>>;

static WORKSPACE: Mutex<Option<Handle>> = Mutex::new(None);

/// This app's database, `mycel.sqlite` in its data folder.
pub(crate) fn database_path(dir: &std::path::Path) -> std::path::PathBuf {
    dir.join("mycel.sqlite")
}

fn open_store(dir: &std::path::Path) -> Result<Store, String> {
    Store::open(&database_path(dir))
}

/// The workspace, opened on first use: the one chosen last
/// ([`crate::workspaces`]), or the first.
fn workspace(sys: &System) -> Result<Handle, String> {
    let mut slot = lock(&WORKSPACE);
    if let Some(opened) = &*slot {
        return Ok(Arc::clone(opened));
    }
    let dir = sys.data_dir.as_ref().ok_or("this app has no data folder")?;
    crate::settle::keep_packages_in(dir);
    let store = open_store(dir)?;
    // A linked page's file stays an opened file across restarts, so it can
    // be saved, checked and watched before it is opened again.
    for link in links::all(&store)? {
        crate::files::seed_known(&link.path, link.disk);
    }
    let entry = crate::workspaces::chosen(&store, dir)?;
    let opened = Opened::new(store, entry)?;
    // The library's fonts and granted hosts reach every engine.
    crate::library::load(&opened.store, &opened.entry.id, &opened.index)?;
    // Not syncing is no reason not to open the workspace.
    if let Err(error) = crate::sync::attach(&opened.store, &database_path(dir), &opened.entry.id) {
        log::warn!("sync: {error}");
    }
    let opened = Arc::new(Mutex::new(opened));
    *slot = Some(Arc::clone(&opened));
    Ok(opened)
}

/// Closes the open workspace and opens workspace `entry` in its place; the
/// index's listeners are told (the page list changed). Calls already
/// running on the one closed finish there.
pub(crate) fn reopen(data_dir: &std::path::Path, entry: crate::workspaces::WorkspaceEntry) -> Result<(), String> {
    let opened = Opened::new(open_store(data_dir)?, entry)?;
    // Engines can't drop a font: ones holding the old library's start
    // afresh (without it), before the new library's fonts reach them all.
    if crate::library::forget() {
        crate::renew_engines();
    }
    crate::library::load(&opened.store, &opened.entry.id, &opened.index)?;
    if let Err(error) = crate::sync::attach(&opened.store, &database_path(data_dir), &opened.entry.id) {
        log::warn!("sync: {error}");
    }
    *lock(&WORKSPACE) = Some(Arc::new(Mutex::new(opened)));
    lock(listeners()).retain(|listener| listener.send(()).is_ok());
    Ok(())
}

/// Erases the stored data of workspace `workspace` (main's
/// `Workspace.erase`): its pages, their file links, its index and what it
/// kept on this device; then the assets only it used, but those being
/// added. Returns how many assets went. Its data must be up to date
/// ([`crate::upgrade::workspace`]), so its documents have their names.
pub(crate) fn erase(store: &Store, workspace: &str) -> Result<u32, String> {
    let index = store.load(&crate::names::index(workspace))?;
    let mut pages: std::collections::BTreeSet<String> = tree::entries(&index, &HashMap::new())
        .values()
        .map(info)
        .filter(|page| page.kind == "page")
        .map(|page| page.id)
        .collect();
    // Pages the index no longer lists (deleted while their document stayed)
    // are the workspace's too.
    pages.extend(store.names()?.iter().filter_map(|name| crate::names::page_id(workspace, name)));
    let mut its_assets = std::collections::HashSet::new();
    asset_keys_of(&index, &mut its_assets);
    for id in &pages {
        let name = crate::names::page(workspace, id);
        asset_keys_of(&store.load(&name)?, &mut its_assets);
        store.remove(&name)?;
        links::remove_link(store, id)?;
    }
    store.remove(&crate::names::index(workspace))?;
    crate::device::forget_workspace(store, workspace)?;
    sweep_assets(store, its_assets, being_added)
}

/// A page or folder of the workspace (the store's `PageMeta`).
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PageInfo {
    pub id: String,
    /// `"page"` or `"folder"`.
    pub kind: String,
    /// The page or folder it is in; `null` at the top.
    pub parent_id: Option<String>,
    /// Its place among its siblings, ascending.
    pub order: f64,
    pub starred: bool,
    pub title: String,
    /// `"manual"` once the user named it; `"auto"` titles follow its content.
    pub title_source: String,
    /// The file on disk a desktop app's open file page stands for; such
    /// pages aren't in the tree.
    pub file: Option<String>,
    /// When it was made, in milliseconds since the epoch (0 when unknown).
    pub created_at: f64,
    /// Milliseconds since the epoch.
    pub updated_at: f64,
}

/// An opened page.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Page {
    pub id: String,
    pub title: String,
    /// Its blocks, as the editor's document JSON.
    pub blocks: String,
    /// Its Typst source, for the preview.
    pub source: String,
    /// Its files given to the engine, by path.
    pub files: Vec<String>,
}

/// The fields of index entry `meta`: a map of its own (schema 1), or one
/// plain object (before, and what an older Mycel writes).
fn meta_json<T: yrs::ReadTxn>(meta: &Out, txn: &T) -> Option<JsonMap<String, Value>> {
    match meta {
        Out::Any(any) => match ydoc::any_to_json(any) {
            Value::Object(map) => Some(map),
            _ => None,
        },
        Out::YMap(map) => Some(
            map.iter(txn)
                .filter_map(|(key, value)| match value {
                    Out::Any(any) => Some((key.to_owned(), ydoc::any_to_json(&any))),
                    _ => None,
                })
                .collect(),
        ),
        _ => None,
    }
}

/// The fields of page `id`'s index entry, when the index has it.
fn page_meta(index: &Doc, id: &str) -> Option<JsonMap<String, Value>> {
    let txn = index.transact();
    let meta = txn.get_map("pages")?.get(&txn, id)?;
    meta_json(&meta, &txn)
}

/// Page `id`'s title in `index`, "Untitled" when it has none.
fn title_of(index: &Doc, id: &str) -> String {
    page_meta(index, id).map_or_else(|| "Untitled".into(), |meta| info(&meta).title)
}

/// A page file kept in the asset store, as its `files` entry names it: the
/// asset's content key and, from schema 1, its size in bytes. Fetching the
/// asset from a peer is held to that size: no peer can make this device
/// take in more bytes than the page says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AssetRef {
    pub key: String,
    /// `None` for entries from before schema 1 whose asset isn't on this
    /// device (there was no size to record).
    pub size: Option<u64>,
}

impl AssetRef {
    /// The asset `value` (a `files` entry) names: `{ key, size }`, or a bare
    /// key from before schema 1.
    pub(crate) fn read(value: &Out) -> Option<Self> {
        match value {
            Out::Any(Any::String(key)) => Some(Self {
                key: key.to_string(),
                size: None,
            }),
            Out::Any(any @ Any::Map(_)) => {
                let json = ydoc::any_to_json(any);
                Some(Self {
                    key: json["key"].as_str()?.to_owned(),
                    size: json["size"].as_u64(),
                })
            }
            _ => None,
        }
    }

    /// This reference as a `files` entry: `{ key, size }`.
    pub(crate) fn value(&self) -> Any {
        let mut json = JsonMap::new();
        json.insert("key".into(), Value::from(self.key.as_str()));
        if let Some(size) = self.size {
            json.insert("size".into(), Value::from(size));
        }
        ydoc::json_to_any(&Value::Object(json))
    }
}

/// Stores `data` in `store`'s assets; the `files` entry naming it.
fn put_asset_ref(store: &Store, data: &[u8]) -> Result<AssetRef, String> {
    Ok(AssetRef {
        key: store.put_asset(data)?,
        size: Some(data.len() as u64),
    })
}

fn info(meta: &JsonMap<String, Value>) -> PageInfo {
    let text = |key: &str| meta.get(key).and_then(Value::as_str).map(str::to_owned);
    let number = |key: &str| meta.get(key).and_then(Value::as_f64).unwrap_or(0.0);
    PageInfo {
        id: text("id").unwrap_or_default(),
        // Entries from before folders existed lack the tree's fields
        // (the store's `normalize`).
        kind: text("kind").unwrap_or_else(|| "page".into()),
        parent_id: text("parentId"),
        order: meta
            .get("order")
            .and_then(Value::as_f64)
            .unwrap_or_else(|| number("createdAt")),
        starred: meta
            .get("starred")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        title: text("title").unwrap_or_else(|| "Untitled".into()),
        title_source: text("titleSource").unwrap_or_else(|| "auto".into()),
        // An empty path is no file, as the store's `!p.file` reads it.
        file: text("file").filter(|f| !f.is_empty()),
        created_at: number("createdAt"),
        updated_at: number("updatedAt"),
    }
}

/// A page's blocks with its document attributes, as Mycel's document model.
fn page_node(doc: &Doc) -> Result<mycel_doc_model::Node, String> {
    let txn = doc.transact();
    let fragment = txn.get_xml_fragment("default");
    let mut json = fragment
        .map(|f| ydoc::fragment_to_json(&f, &txn))
        .unwrap_or_else(|| serde_json::json!({ "type": "doc", "content": [] }));
    if let Some(attrs) = txn.get_map("attrs") {
        let own: JsonMap<String, Value> = attrs
            .iter(&txn)
            .filter_map(|(k, v)| match v {
                Out::Any(any) => Some((k.to_owned(), ydoc::any_to_json(&any))),
                _ => None,
            })
            .collect();
        if !own.is_empty() {
            json["attrs"] = Value::Object(own);
        }
    }
    serde_json::from_value(json).map_err(|e| format!("the page's blocks: {e}"))
}

/// Page document `doc`'s Typst source.
pub(crate) fn page_source(doc: &Doc) -> Result<String, String> {
    typst_of(&page_node(doc)?)
}

fn typst_of(node: &mycel_doc_model::Node) -> Result<String, String> {
    mycel_doc_model::to_typst(node)
        .map(|s| s.source)
        .map_err(|e| e.to_string())
}

/// A page's files: its binary files from the asset store, and its text
/// files (a chapter kept as blocks becomes its Typst).
fn page_files(store: &Store, doc: &Doc) -> Vec<crate::bundle::File> {
    let txn = doc.transact();
    let mut files = Vec::new();
    if let Some(map) = txn.get_map("files") {
        for (path, value) in map.iter(&txn) {
            if let Some(asset) = AssetRef::read(&value)
                && let Ok(Some(bytes)) = store.asset(&asset.key)
            {
                files.push((path.to_owned(), bytes));
            }
        }
    }
    if let Some(map) = txn.get_map("sources") {
        for (path, source) in map.iter(&txn) {
            let text = match source {
                Out::YText(text) => Some(text.get_string(&txn)),
                Out::YXmlFragment(fragment) => {
                    let json = ydoc::fragment_to_json(&fragment, &txn);
                    serde_json::from_value::<mycel_doc_model::Node>(json)
                        .ok()
                        .and_then(|node| typst_of(&node).ok())
                }
                _ => None,
            };
            if let Some(text) = text {
                files.push((path.to_owned(), text.into_bytes()));
            }
        }
    }
    files
}

/// Page document `doc` as the editor's document JSON, its Typst, and its
/// files.
pub(crate) fn open_doc(
    store: &Store,
    doc: &Doc,
) -> Result<(String, String, Vec<crate::bundle::File>), String> {
    let node = page_node(doc)?;
    let source = typst_of(&node)?;
    let mut editor = node;
    crate::editor_doc::to_editor(&mut editor);
    let blocks = serde_json::to_string(&editor).map_err(|e| e.to_string())?;
    Ok((blocks, source, page_files(store, doc)))
}

/// The editor's document JSON as the blocks Yjs holds: Mycel's document,
/// without its attributes (those live in the page's `attrs` map).
pub(crate) fn blocks_from_editor(blocks: &str) -> Result<Value, String> {
    let mut node: mycel_doc_model::Node =
        serde_json::from_str(blocks).map_err(|e| format!("the editor's blocks: {e}"))?;
    crate::editor_doc::from_editor(&mut node);
    node.attrs.clear();
    serde_json::to_value(&node).map_err(|e| e.to_string())
}

/// Where `a` and `b` first differ, as a path (`content.2.attrs.level`).
fn first_difference(a: &Value, b: &Value, path: &str) -> Option<String> {
    let at = |key: &str| {
        if path.is_empty() {
            key.to_owned()
        } else {
            format!("{path}.{key}")
        }
    };
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => x.keys().chain(y.keys()).find_map(|k| {
            first_difference(
                &x.get(k).cloned().unwrap_or(Value::Null),
                &y.get(k).cloned().unwrap_or(Value::Null),
                &at(k),
            )
        }),
        (Value::Array(x), Value::Array(y)) => (0..x.len().max(y.len())).find_map(|i| {
            first_difference(
                x.get(i).unwrap_or(&Value::Null),
                y.get(i).unwrap_or(&Value::Null),
                &at(&i.to_string()),
            )
        }),
        _ if a == b => None,
        _ => Some(if path.is_empty() {
            "the document".into()
        } else {
            path.to_owned()
        }),
    }
}

/// Whether writing `blocks` into `doc` would change it, and where: `None`
/// when it wouldn't.
pub(crate) fn would_change(doc: &Doc, blocks: &Value) -> Option<String> {
    let copy = ydoc::new_doc();
    let state = doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default());
    let fragment = copy.get_or_insert_xml_fragment("default");
    copy.transact_mut()
        .apply_update(Update::decode_v1(&state).ok()?)
        .ok()?;
    let before = copy.transact().snapshot();
    let was = ydoc::fragment_to_json(&fragment, &copy.transact());
    ydoc::update_fragment(&mut copy.transact_mut(), &fragment, blocks);
    if copy.transact().snapshot() == before {
        return None;
    }
    let now = ydoc::fragment_to_json(&fragment, &copy.transact());
    Some(first_difference(&was, &now, "").unwrap_or_else(|| "its structure".into()))
}

/// The title page document `doc` with content `blocks` gets while it isn't
/// named by hand (the web app's `autoTitle`): its template's `title`
/// ([`template_title`]), else [`auto_title`].
fn page_title(doc: &Doc, blocks: &Value) -> Option<String> {
    template_title(doc).or_else(|| auto_title(blocks))
}

/// The `title` argument of page document `doc`'s template, when it is a
/// content block (`[A *bold* title]`), as plain text: `*`, `_`, `` ` `` and
/// `\` removed, trimmed, at most 80 characters. Anything else (a string, a
/// variable, no template) gives `None`, as the web app's `autoTitle`.
/// Without one, the title the header's `#set document(..)` gives the
/// document, which a string may give too.
fn template_title(doc: &Doc) -> Option<String> {
    let txn = doc.transact();
    let Some(Out::Any(template)) = txn.get_map("attrs")?.get(&txn, "template") else {
        return None;
    };
    let template = ydoc::any_to_json(&template);
    let title_in = |args: &Value| -> Option<String> {
        args.as_array()?
            .iter()
            .find(|arg| arg["name"] == "title")?["value"]
            .as_str()
            .map(str::to_owned)
    };
    let (value, document) = match title_in(&template["args"]) {
        Some(value) => (value, false),
        None => (title_in(&template["document"]["args"])?, true),
    };
    let text = match unwrap_content(&value) {
        Some(text) => text,
        None if document => plain_string(&value)?,
        None => return None,
    };
    let title: String = text
        .chars()
        .filter(|c| !matches!(c, '*' | '_' | '`' | '\\'))
        .collect();
    let title: String = title.trim().chars().take(80).collect();
    (!title.is_empty()).then_some(title)
}

/// The text of `code` when it is one string literal without escapes.
fn plain_string(code: &str) -> Option<&str> {
    let inner = code.trim().strip_prefix('"')?.strip_suffix('"')?;
    (!inner.contains(['"', '\\'])).then_some(inner)
}

/// The markup inside Typst `code` when it is one content block whose closing
/// bracket ends it (`[a]`, not `[a] + [b]`), `\` escaping the next
/// character: the editor's `unwrapContent`.
fn unwrap_content(code: &str) -> Option<&str> {
    let text = code.trim();
    if !text.starts_with('[') {
        return None;
    }
    let mut depth = 0_usize;
    let mut chars = text.char_indices();
    while let Some((at, c)) = chars.next() {
        match c {
            '\\' => {
                chars.next();
            }
            '[' => depth += 1,
            ']' => {
                depth -= 1;
                if depth == 0 {
                    return (at == text.len() - 1).then(|| &text[1..at]);
                }
            }
            _ => {}
        }
    }
    None
}

/// The title Mycel gives a page from its content: its first heading, else
/// its first text, at most 80 characters (the web app's `autoTitle`,
/// without the template's `title`: [`page_title`] adds it).
fn auto_title(blocks: &Value) -> Option<String> {
    fn text(node: &Value) -> String {
        match node["text"].as_str() {
            Some(t) => t.to_owned(),
            None => node["content"]
                .as_array()
                .into_iter()
                .flatten()
                .map(text)
                .collect(),
        }
    }
    fn walk(node: &Value, heading: &mut Option<String>, first: &mut Option<String>) {
        for child in node["content"].as_array().into_iter().flatten() {
            if heading.is_some() {
                return;
            }
            let textblock = child["content"]
                .as_array()
                .is_some_and(|c| c.iter().any(|n| n["type"] == "text"));
            let content = text(child).trim().to_owned();
            if child["type"] == "heading" && !content.is_empty() {
                *heading = Some(content);
            } else if textblock {
                if first.is_none() && !content.is_empty() {
                    *first = Some(content);
                }
            } else {
                walk(child, heading, first);
            }
        }
    }
    let (mut heading, mut first) = (None, None);
    walk(blocks, &mut heading, &mut first);
    heading.or(first).map(|t| t.chars().take(80).collect())
}

/// Writes what `doc` changed since `before` as an update of document `name`,
/// recording that this schema wrote it ([`crate::schema::stamp`]). Refused
/// for a document a newer Mycel wrote: callers check before they change one,
/// and this is the last line.
pub(crate) fn save(store: &Store, name: &str, doc: &Doc, before: &Snapshot) -> Result<bool, String> {
    // Deletions leave the state vector as it was: compare the delete sets too.
    if doc.transact().snapshot() == *before {
        return Ok(false);
    }
    crate::schema::check_writable(doc).map_err(|e| format!("{name}: {e}"))?;
    crate::schema::stamp(doc);
    let update = doc.transact().encode_state_as_update_v1(&before.state_map);
    store.append(name, &update)?;
    Ok(true)
}

/// Opened page `id`'s document, when edits are written to it.
fn writable_page<'a>(opened: &'a Opened, id: &str) -> Result<&'a Doc, String> {
    match opened.pages.get(id) {
        None => Err(format!("page {id} isn't open")),
        Some((_, false)) => Err(format!("page {id} is read-only here")),
        Some((doc, true)) => {
            crate::schema::check_writable(doc)?;
            Ok(doc)
        }
    }
}

/// [`Pages::edit`]: writes the editor's `blocks` into opened page `id`,
/// notes the change in the index, and returns the page's Typst.
fn edit_page(opened: &Opened, id: &str, blocks: &str) -> Result<String, String> {
    if !opened.pages.contains_key(id) {
        return Err(format!("page {id} isn't open"));
    }
    let json = blocks_from_editor(blocks)?;
    let doc = writable_page(opened, id)?;
    let before = doc.transact().snapshot();
    let fragment = doc.get_or_insert_xml_fragment("default");
    ydoc::update_fragment(&mut doc.transact_mut(), &fragment, &json);
    if save(&opened.store, &opened.page_name(id), doc, &before)? {
        touch(opened, id, page_title(doc, &json))?;
        record_links(opened, id, &page_links_in(&json))?;
    }
    typst_of(&page_node(doc)?)
}

/// The document attributes the editor keeps in a page's `attrs` map
/// (`DocAttrsSync`'s `keys`).
const DOC_ATTR_KEYS: [&str; 2] = ["template", "defaultTemplateArgs"];

/// [`Pages::set_attrs`]: writes `attrs`' document attributes into opened
/// page `id`'s `attrs` map (`null` removes one, an equal value is left
/// alone); returns whether anything was saved. A change of the template's
/// `title` retitles a page not named by hand ([`page_title`]).
fn set_page_attrs(opened: &Opened, id: &str, attrs: &Value) -> Result<bool, String> {
    let attrs = attrs
        .as_object()
        .ok_or("the page's attributes aren't an object")?;
    let doc = writable_page(opened, id)?;
    let titled = template_title(doc);
    let before = doc.transact().snapshot();
    let map = doc.get_or_insert_map("attrs");
    {
        let mut txn = doc.transact_mut();
        for key in DOC_ATTR_KEYS {
            let Some(value) = attrs.get(key) else {
                continue;
            };
            let stored = match map.get(&txn, key) {
                Some(Out::Any(any)) => Some(ydoc::any_to_json(&any)),
                // Not a plain value (never the editor's): replaced.
                Some(_) => Some(Value::Null),
                None => None,
            };
            if value.is_null() {
                if stored.is_some() {
                    map.remove(&mut txn, key);
                }
            } else if stored.as_ref() != Some(value) {
                map.insert(&mut txn, key, ydoc::json_to_any(value));
            }
        }
    }
    let saved = save(&opened.store, &opened.page_name(id), doc, &before)?;
    if saved {
        let title = if template_title(doc) == titled {
            None
        } else {
            content_title(doc)
        };
        touch(opened, id, title)?;
    }
    Ok(saved)
}

/// Notes in the index that page `id` changed (the store's `touch`): its
/// time, and its title unless the user named it.
fn touch(opened: &Opened, id: &str, title: Option<String>) -> Result<(), String> {
    let Some(meta) = page_meta(&opened.index, id) else {
        return Ok(());
    };
    let mut fields = vec![("updatedAt", Value::from(now_millis()))];
    if meta.get("titleSource").and_then(Value::as_str) != Some("manual")
        && let Some(title) = title
    {
        fields.push(("title", Value::String(title)));
    }
    let before = opened.index.transact().snapshot();
    tree::set_fields(&opened.index, id, &fields)?;
    save_index(opened, &before).map(drop)
}

/// What a link to a page starts with (the store's `PAGE_LINK_PREFIX`).
const PAGE_LINK_PREFIX: &str = "mycel://page/";

/// The pages ProseMirror JSON `blocks` links to (`mycel://page/<id>` link
/// marks), sorted, each once: the store's `pageLinksIn`.
fn page_links_in(blocks: &Value) -> Vec<String> {
    fn walk(node: &Value, found: &mut std::collections::BTreeSet<String>) {
        for mark in node["marks"].as_array().into_iter().flatten() {
            let target = mark["attrs"]["href"]
                .as_str()
                .and_then(|href| href.strip_prefix(PAGE_LINK_PREFIX))
                .and_then(|rest| rest.split(['?', '#']).next())
                .filter(|id| !id.is_empty());
            if mark["type"] == "link"
                && let Some(id) = target
            {
                found.insert(id.to_owned());
            }
        }
        for child in node["content"].as_array().into_iter().flatten() {
            walk(child, found);
        }
    }
    let mut found = std::collections::BTreeSet::new();
    walk(blocks, &mut found);
    found.into_iter().collect()
}

/// The pages page document `doc` links to ([`page_links_in`]).
fn page_links_of(doc: &Doc) -> Vec<String> {
    let txn = doc.transact();
    txn.get_xml_fragment("default")
        .map(|fragment| page_links_in(&ydoc::fragment_to_json(&fragment, &txn)))
        .unwrap_or_default()
}

/// Notes on this device that page `id` links to `targets` (the store's
/// `recordLinks`, kept out of the shared index: it is derived from the
/// pages, so each device works it out); folders have no entry.
fn record_links(opened: &Opened, id: &str, targets: &[String]) -> Result<(), String> {
    if !page_meta(&opened.index, id).is_some_and(|meta| info(&meta).kind == "page") {
        return Ok(());
    }
    crate::device::set_page_links(&opened.store, &opened.entry.id, id, targets)
}

/// Every page's links, by page: pages with no entry yet (not opened since
/// links were indexed) are read once to make one (the store's `indexLinks`).
fn page_links(opened: &Opened) -> Result<HashMap<String, Vec<String>>, String> {
    let pages: Vec<PageInfo> = tree::entries(&opened.index, &HashMap::new()).values().map(info).collect();
    let mut known: HashMap<String, Vec<String>> =
        crate::device::page_links(&opened.store, &opened.entry.id)?.into_iter().collect();
    let unindexed: Vec<&PageInfo> = pages
        .iter()
        .filter(|p| p.kind == "page" && !known.contains_key(&p.id))
        .collect();
    for page in unindexed {
        let targets = page_links_of(&opened.store.load(&opened.page_name(&page.id))?);
        record_links(opened, &page.id, &targets)?;
        known.insert(page.id.clone(), targets);
    }
    let pages: HashMap<String, PageInfo> = pages.into_iter().map(|p| (p.id.clone(), p)).collect();
    known.retain(|id, _| pages.get(id).is_some_and(|p| p.kind == "page"));
    Ok(known)
}

/// The pages `id` links to (`from` true), or the pages that link to `id`
/// (not `id` itself, by title), as last indexed.
fn linked_pages(opened: &Opened, id: &str, from: bool) -> Result<Vec<PageInfo>, String> {
    let links = page_links(opened)?;
    let meta = |id: &str| page_meta(&opened.index, id).map(|meta| info(&meta));
    if from {
        return Ok(links.get(id).into_iter().flatten().filter_map(|target| meta(target)).collect());
    }
    let mut found: Vec<PageInfo> = links
        .iter()
        .filter(|(source, targets)| source.as_str() != id && targets.iter().any(|t| t == id))
        .filter_map(|(source, _)| meta(source))
        .collect();
    found.sort_by(|a, b| a.title.cmp(&b.title).then_with(|| a.id.cmp(&b.id)));
    Ok(found)
}

/// Milliseconds since the epoch.
fn now_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

/// The senders of the index's listeners ([`Pages::on`]); one gone is dropped.
fn listeners() -> &'static Mutex<Vec<tokio::sync::mpsc::UnboundedSender<()>>> {
    static LISTENERS: Mutex<Vec<tokio::sync::mpsc::UnboundedSender<()>>> = Mutex::new(Vec::new());
    &LISTENERS
}

/// Writes what the index changed since `before` and, when it did, tells the
/// listeners.
fn save_index(opened: &Opened, before: &Snapshot) -> Result<bool, String> {
    let changed = save(&opened.store, &crate::names::index(&opened.entry.id), &opened.index, before)?;
    if changed {
        lock(listeners()).retain(|listener| listener.send(()).is_ok());
    }
    Ok(changed)
}

/// A new page id, as `crypto.randomUUID()` makes them (version 4).
pub(crate) fn new_id() -> Result<String, String> {
    let mut bytes = [0_u8; 16];
    getrandom::fill(&mut bytes).map_err(|e| format!("no random numbers: {e}"))?;
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    Ok(format!(
        "{}-{}-{}-{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..]
    ))
}

/// `n` as JSON as JS would hold it: whole numbers as integers.
fn json_number(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() <= yrs::Number::F64_MAX_SAFE_INTEGER {
        Value::from(n as i64)
    } else {
        serde_json::Number::from_f64(n).map_or(Value::Null, Value::Number)
    }
}

/// `meta` with the fields entries from before folders lack filled in, as
/// the store's `normalize` does before it writes an entry back.
fn normalized(mut meta: JsonMap<String, Value>) -> JsonMap<String, Value> {
    let created = meta.get("createdAt").cloned().unwrap_or(Value::from(0));
    let defaults = [
        ("kind", Value::from("page")),
        ("parentId", Value::Null),
        ("order", created),
        ("starred", Value::Bool(false)),
        ("title", Value::from("Untitled")),
        ("titleSource", Value::from("auto")),
        ("file", Value::Null),
        ("createdAt", Value::from(0)),
        ("updatedAt", Value::from(0)),
    ];
    for (key, value) in defaults {
        meta.entry(key).or_insert(value);
    }
    meta
}

/// The tree's operations on the index document: the store's `Workspace`
/// `create`, `move`, `rename`, `setStarred` and `remove`, each one
/// transaction of the index. Saving it is the caller's.
///
/// Each page's entry is a map of its own fields, and an operation writes
/// only the fields it changes, so a move on one device and a rename, star
/// or edit on another both stay once they meet. Reading repairs what
/// concurrent operations can still leave ([`repair_parents`]).
///
/// Which pages are open files (the store's `file`) is this device's to know:
/// the functions reading the tree take `files`, the path of each linked
/// page's file by page id ([`links::paths`]), and the index holds no paths.
pub(crate) mod tree {
    use super::*;
    use std::collections::HashSet;
    use yrs::{In, MapPrelim};

    /// Every entry of the index, normalized, by id, as this device sees it:
    /// `file` from `files` (never from the index), and parents repaired
    /// ([`repair_parents`]).
    pub(crate) fn entries(index: &Doc, files: &HashMap<String, String>) -> HashMap<String, JsonMap<String, Value>> {
        let txn = index.transact();
        let Some(pages) = txn.get_map("pages") else {
            return HashMap::new();
        };
        let mut all: HashMap<String, JsonMap<String, Value>> = pages
            .iter(&txn)
            .filter_map(|(id, meta)| {
                let mut meta = normalized(meta_json(&meta, &txn)?);
                // The key names the page, whatever its fields say.
                meta.insert("id".into(), Value::from(id));
                meta.insert("file".into(), files.get(id).map_or(Value::Null, |path| Value::from(path.as_str())));
                Some((id.to_owned(), meta))
            })
            .collect();
        repair_parents(&mut all);
        all
    }

    /// Reads as at the top what concurrent changes can leave without a place
    /// in the tree: a page whose parent is gone (deleted on one device while
    /// moved into it on another), and a cycle of parents (A moved into B on
    /// one device while B moved into A on another). In a cycle, the page with
    /// the smallest id goes to the top, so every device repairs it alike. The
    /// index isn't changed: the next move writes a real parent.
    pub(crate) fn repair_parents(all: &mut HashMap<String, JsonMap<String, Value>>) {
        let orphans: Vec<String> = all
            .iter()
            .filter(|(_, meta)| parent_of(meta).is_some_and(|parent| !all.contains_key(parent)))
            .map(|(id, _)| id.clone())
            .collect();
        for id in orphans {
            if let Some(meta) = all.get_mut(&id) {
                meta.insert("parentId".into(), Value::Null);
            }
        }
        let mut ids: Vec<String> = all.keys().cloned().collect();
        ids.sort();
        let mut rooted: HashSet<String> = HashSet::new();
        for start in ids {
            loop {
                let mut path: Vec<String> = Vec::new();
                let mut at = Some(start.clone());
                let mut cycle = None;
                while let Some(current) = at {
                    if rooted.contains(&current) {
                        break;
                    }
                    if let Some(from) = path.iter().position(|seen| *seen == current) {
                        cycle = path[from..].iter().min().cloned();
                        break;
                    }
                    at = all.get(&current).and_then(parent_of).map(str::to_owned);
                    path.push(current);
                }
                match cycle {
                    Some(lowest) => {
                        if let Some(meta) = all.get_mut(&lowest) {
                            meta.insert("parentId".into(), Value::Null);
                        }
                    }
                    None => {
                        rooted.extend(path);
                        break;
                    }
                }
            }
        }
    }

    /// `meta` as a new entry's map.
    fn entry_map(meta: &JsonMap<String, Value>) -> MapPrelim {
        meta.iter()
            .map(|(key, value)| (key.as_str(), In::Any(ydoc::json_to_any(value))))
            .collect()
    }

    /// Sets `fields` of page `id`'s entry, each its own key of the entry's
    /// map, leaving the other fields (and fields this Mycel doesn't know) as
    /// they are; a field that already has its value isn't written. An entry
    /// in the old form (one plain object: from before schema 1, or from an
    /// older Mycel) becomes a map first.
    ///
    /// # Errors
    /// When the index has no page `id`.
    pub(crate) fn set_fields(index: &Doc, id: &str, fields: &[(&str, Value)]) -> Result<(), String> {
        let pages = index.get_or_insert_map("pages");
        let mut txn = index.transact_mut();
        match pages.get(&txn, id) {
            Some(Out::YMap(map)) => {
                for (key, value) in fields {
                    let same = match map.get(&txn, key) {
                        Some(Out::Any(any)) => ydoc::any_to_json(&any) == *value,
                        _ => false,
                    };
                    if !same {
                        map.insert(&mut txn, *key, ydoc::json_to_any(value));
                    }
                }
            }
            Some(old @ Out::Any(_)) => {
                let mut meta = meta_json(&old, &txn).unwrap_or_default();
                for (key, value) in fields {
                    meta.insert((*key).to_owned(), value.clone());
                }
                pages.insert(&mut txn, id, entry_map(&meta));
            }
            _ => return Err(format!("there is no page {id}")),
        }
        Ok(())
    }

    /// Makes every entry of `index` in the old form (one plain object) a map
    /// of its fields, and drops the `file` field (a path on one device,
    /// which `files` keeps now). Returns the `file` paths dropped, by page.
    pub(crate) fn upgrade_entries(index: &Doc) -> Vec<(String, String)> {
        let pages = index.get_or_insert_map("pages");
        let mut txn = index.transact_mut();
        let entries: Vec<(String, Out)> = pages.iter(&txn).map(|(id, meta)| (id.to_owned(), meta)).collect();
        let mut paths = Vec::new();
        for (id, meta) in entries {
            let Some(mut fields) = meta_json(&meta, &txn) else {
                continue;
            };
            if let Some(path) = fields.remove("file").as_ref().and_then(Value::as_str).filter(|p| !p.is_empty()) {
                paths.push((id.clone(), path.to_owned()));
            }
            match meta {
                Out::YMap(map) => {
                    if map.get(&txn, "file").is_some() {
                        map.remove(&mut txn, "file");
                    }
                }
                _ => {
                    pages.insert(&mut txn, id.as_str(), entry_map(&fields));
                }
            }
        }
        paths
    }

    fn order_of(meta: &JsonMap<String, Value>) -> f64 {
        meta.get("order").and_then(Value::as_f64).unwrap_or(0.0)
    }

    fn parent_of(meta: &JsonMap<String, Value>) -> Option<&str> {
        meta.get("parentId").and_then(Value::as_str)
    }

    /// `parent`'s children in the tree (open-file pages aren't), in order.
    fn children<'a>(
        all: &'a HashMap<String, JsonMap<String, Value>>,
        parent: Option<&str>,
    ) -> Vec<(&'a String, &'a JsonMap<String, Value>)> {
        let mut children: Vec<_> = all
            .iter()
            .filter(|(_, meta)| {
                parent_of(meta) == parent
                    && meta
                        .get("file")
                        .and_then(Value::as_str)
                        .is_none_or(str::is_empty)
            })
            .collect();
        let created = |m: &JsonMap<String, Value>| m.get("createdAt").and_then(Value::as_f64).unwrap_or(0.0);
        children.sort_by(|(a_id, a), (b_id, b)| {
            order_of(a)
                .total_cmp(&order_of(b))
                .then_with(|| created(a).total_cmp(&created(b)))
                .then_with(|| a_id.cmp(b_id))
        });
        children
    }

    /// Whether `id` is `ancestor` or lies inside it.
    fn is_within(all: &HashMap<String, JsonMap<String, Value>>, id: &str, ancestor: &str) -> bool {
        let mut seen = HashSet::new();
        let mut at = Some(id);
        while let Some(current) = at {
            if current == ancestor {
                return true;
            }
            if !seen.insert(current) {
                return false;
            }
            at = all.get(current).and_then(parent_of);
        }
        false
    }

    /// Adds page `id` (or a folder) titled `title` at the end of `parent`'s
    /// children, made at `now`.
    pub(crate) fn create(
        index: &Doc,
        files: &HashMap<String, String>,
        id: &str,
        title: &str,
        parent: Option<&str>,
        kind: &str,
        now: i64,
    ) -> Result<(), String> {
        if kind != "page" && kind != "folder" {
            return Err(format!("a page's kind is \"page\" or \"folder\", not {kind:?}"));
        }
        let all = entries(index, files);
        if let Some(parent) = parent
            && !all.contains_key(parent)
        {
            return Err(format!("there is no page {parent} to put it in"));
        }
        let order = children(&all, parent).last().map_or(0.0, |(_, m)| order_of(m)) + 1.0;
        // A folder's name is always the user's; pages take theirs from content.
        let title_source = if kind == "folder" { "manual" } else { "auto" };
        let meta: JsonMap<String, Value> = [
            ("id", Value::from(id)),
            ("kind", Value::from(kind)),
            ("parentId", parent.map_or(Value::Null, Value::from)),
            ("order", json_number(order)),
            ("starred", Value::Bool(false)),
            ("title", Value::from(title)),
            ("titleSource", Value::from(title_source)),
            ("createdAt", Value::from(now)),
            ("updatedAt", Value::from(now)),
        ]
        .into_iter()
        .map(|(key, value)| (key.to_owned(), value))
        .collect();
        let pages = index.get_or_insert_map("pages");
        pages.insert(&mut index.transact_mut(), id, entry_map(&meta));
        Ok(())
    }

    /// Gives page `id` the user's title `title`, at `now`.
    pub(super) fn rename(index: &Doc, id: &str, title: &str, now: i64) -> Result<(), String> {
        set_fields(
            index,
            id,
            &[
                ("title", Value::from(title)),
                ("titleSource", Value::from("manual")),
                ("updatedAt", Value::from(now)),
            ],
        )
    }

    /// Gives page `id` title `title` taken from its content, which it
    /// follows from now on (the store's `followContent`), at `now`.
    pub(super) fn follow_content(index: &Doc, id: &str, title: &str, now: i64) -> Result<(), String> {
        set_fields(
            index,
            id,
            &[
                ("title", Value::from(title)),
                ("titleSource", Value::from("auto")),
                ("updatedAt", Value::from(now)),
            ],
        )
    }

    /// Whether the index has page `id`.
    pub(super) fn exists(index: &Doc, id: &str) -> bool {
        let txn = index.transact();
        txn.get_map("pages")
            .is_some_and(|pages| pages.get(&txn, id).is_some())
    }

    /// The pages of the tree, in their order among their siblings: not the
    /// pages that are open files here (`files`).
    pub(super) fn listed(index: &Doc, files: &HashMap<String, String>) -> Vec<PageInfo> {
        let mut list: Vec<PageInfo> = entries(index, files)
            .values()
            .map(info)
            .filter(|p| p.file.is_none())
            .collect();
        list.sort_by(|a, b| a.order.total_cmp(&b.order).then_with(|| a.id.cmp(&b.id)));
        list
    }

    /// The pages that are working copies of files on this device, by file
    /// name.
    pub(super) fn opened_files(index: &Doc, files: &HashMap<String, String>) -> Vec<PageInfo> {
        let mut pages: Vec<PageInfo> = entries(index, files)
            .values()
            .map(info)
            .filter(|page| page.file.is_some())
            .collect();
        let name = |page: &PageInfo| {
            let file = page.file.as_deref().unwrap_or_default();
            file.rsplit(['/', '\\']).next().unwrap_or(file).to_owned()
        };
        pages.sort_by(|a, b| name(a).cmp(&name(b)).then_with(|| a.id.cmp(&b.id)));
        pages
    }

    /// Stars or unstars page `id`.
    pub(super) fn set_starred(index: &Doc, id: &str, starred: bool) -> Result<(), String> {
        set_fields(index, id, &[("starred", Value::Bool(starred))])
    }

    /// Moves `id` into `parent`, before its child `before` (else last);
    /// `false`, and nothing moved, when `id` is unknown or `parent` is `id`
    /// or inside it.
    pub(super) fn move_to(
        index: &Doc,
        files: &HashMap<String, String>,
        id: &str,
        parent: Option<&str>,
        before: Option<&str>,
    ) -> bool {
        let all = entries(index, files);
        if !all.contains_key(id) {
            return false;
        }
        if parent.is_some_and(|parent| !all.contains_key(parent) || is_within(&all, parent, id)) {
            return false;
        }
        let siblings: Vec<(&String, f64)> = children(&all, parent)
            .into_iter()
            .filter(|(other, _)| other.as_str() != id)
            .map(|(other, m)| (other, order_of(m)))
            .collect();
        let at = before.and_then(|before| siblings.iter().position(|(other, _)| other.as_str() == before));
        let order = match at {
            Some(0) => siblings[0].1 - 1.0,
            Some(i) => (siblings[i - 1].1 + siblings[i].1) / 2.0,
            None => siblings.last().map_or(0.0, |(_, order)| *order) + 1.0,
        };
        set_fields(
            index,
            id,
            &[
                ("parentId", parent.map_or(Value::Null, Value::from)),
                ("order", json_number(order)),
            ],
        )
        .is_ok()
    }

    /// Removes `id` and everything inside it from the index; returns the ids
    /// of the pages (not folders) removed, whose documents go too.
    pub(super) fn remove(index: &Doc, files: &HashMap<String, String>, id: &str) -> Result<Vec<String>, String> {
        let all = entries(index, files);
        let root = all.get(id).cloned().ok_or_else(|| format!("there is no page {id}"))?;
        let mut gone = vec![(id.to_owned(), root)];
        let mut i = 0;
        while i < gone.len() {
            let inside: Vec<_> = children(&all, Some(&gone[i].0))
                .into_iter()
                .map(|(child, meta)| (child.clone(), meta.clone()))
                .collect();
            gone.extend(inside);
            i += 1;
        }
        let pages = index.get_or_insert_map("pages");
        let mut txn = index.transact_mut();
        for (gone, _) in &gone {
            pages.remove(&mut txn, gone);
        }
        Ok(gone
            .into_iter()
            .filter(|(_, meta)| meta.get("kind").and_then(Value::as_str) == Some("page"))
            .map(|(id, _)| id)
            .collect())
    }
}

/// Mycel's workspace: its pages, opened and edited as the web app does.
#[module]
pub struct Pages;

#[module]
impl Pages {
    /// Every page and folder in the tree (not desktop open-file pages), in
    /// their order among their siblings.
    pub fn list(sys: System) -> Result<Vec<PageInfo>, String> {
        let workspace = workspace(&sys)?;
        let opened = lock(&workspace);
        Ok(tree::listed(&opened.index, &opened.files()?))
    }

    /// Opens page `id`: its blocks for the editor, its Typst for the
    /// preview, and its files given to engine `engine_id`.
    pub async fn open(id: String, engine_id: u32, sys: System) -> Result<Page, String> {
        let workspace = workspace(&sys)?;
        let engine = crate::engine(engine_id);
        blocking(move || {
            let (doc, blocks, source, files, title, link) = {
                let opened = lock(&workspace);
                let doc = opened.store.load(&opened.page_name(&id))?;
                let (blocks, source, files) = open_doc(&opened.store, &doc)?;
                record_links(&opened, &id, &page_links_of(&doc))?;
                let title = title_of(&opened.index, &id);
                let link = links::link(&opened.store, &id)?;
                (doc, blocks, source, files, title, link)
            };
            // A page linked to a `.mycel` file compiles with the packages the
            // file carries, offline; they aren't files of the page.
            let carried = match &link {
                Some(link) => crate::files::carried_packages(&link.path)?,
                None => Vec::new(),
            };
            let shown: Vec<String> = files.iter().map(|(rel, _)| rel.clone()).collect();
            // Not under the workspace's lock: the engine may be compiling,
            // and the UI thread's calls (`check`, `edit`) take that lock.
            crate::files::give(engine_id, &engine, &[files, carried].concat())?;
            let files = shown;
            let mut opened = lock(&workspace);
            // An engine shows one page: the page it showed before lets go of it.
            opened.engines.retain(|_, shown| *shown != engine_id);
            opened.pages.insert(id.clone(), (doc, false));
            opened.engines.insert(id.clone(), engine_id);
            drop(opened);
            Ok(Page {
                id,
                title,
                blocks,
                source,
                files,
            })
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Whether opened page `id` may be edited: `null` when the editor's
    /// document `blocks`, as it shows the page just opened, writes back as
    /// no change (or the page was empty), else where it would differ, or
    /// that a newer Mycel wrote the page. Edits are written only after this
    /// said `null`: the editor is never bound to what it can't show (nodes
    /// or attributes its schema lacks), nor to a newer schema's page.
    pub fn check(id: String, blocks: String, sys: System) -> Result<Option<String>, String> {
        let workspace = workspace(&sys)?;
        let mut opened = lock(&workspace);
        let (doc, writable) = opened
            .pages
            .get_mut(&id)
            .ok_or_else(|| format!("page {id} isn't open"))?;
        let empty = doc
            .transact()
            .get_xml_fragment("default")
            .is_none_or(|f| yrs::XmlFragment::len(&f, &doc.transact()) == 0);
        let reason = if let Some(newer) = crate::schema::refusal(doc) {
            Some(newer)
        } else if empty {
            None
        } else {
            would_change(doc, &blocks_from_editor(&blocks)?)
        };
        *writable = reason.is_none();
        Ok(reason)
    }

    /// Writes the editor's document `blocks` into opened page `id` and
    /// notes the change in the index. Returns the page's Typst source.
    pub fn edit(id: String, blocks: String, sys: System) -> Result<String, String> {
        let workspace = workspace(&sys)?;
        let opened = lock(&workspace);
        edit_page(&opened, &id, &blocks)
    }

    /// Writes document attributes `attrs` (a JSON object; its keys
    /// `template` and `defaultTemplateArgs`, others ignored, `null`
    /// removing one) into opened page `id`'s `attrs` map, beside its
    /// blocks, as main's `DocAttrsSync` does. A value equal to the stored
    /// one writes nothing. Refused while the page is read-only, as
    /// [`Pages::edit`]; synchronous, so an edit made right after has them
    /// in its Typst.
    pub fn set_attrs(id: String, attrs: String, sys: System) -> Result<(), String> {
        let attrs: Value =
            serde_json::from_str(&attrs).map_err(|e| format!("the page's attributes: {e}"))?;
        let workspace = workspace(&sys)?;
        let opened = lock(&workspace);
        set_page_attrs(&opened, &id, &attrs).map(drop)
    }

    /// Closes page `id`: its document is let go (its edits are saved as
    /// they are made).
    pub fn close(id: String, sys: System) -> Result<(), String> {
        let workspace = workspace(&sys)?;
        let mut opened = lock(&workspace);
        opened.pages.remove(&id);
        opened.engines.remove(&id);
        Ok(())
    }

    /// Makes an empty page (`kind` `"page"`) or folder (`"folder"`) titled
    /// `title` at the end of `parent_id`'s children (`null`: the top);
    /// returns its id. A page's title then follows its first heading, a
    /// folder's stays.
    pub fn create(
        title: String,
        parent_id: Option<String>,
        kind: String,
        sys: System,
    ) -> Result<String, String> {
        let id = new_id()?;
        change_index(&sys, |index, files| {
            tree::create(index, files, &id, &title, parent_id.as_deref(), &kind, now_millis())
        })?;
        Ok(id)
    }

    /// Gives page `id` the title `title`; it no longer follows the page's
    /// content.
    pub fn rename(id: String, title: String, sys: System) -> Result<(), String> {
        change_index(&sys, |index, _| tree::rename(index, &id, &title, now_millis()))
    }

    /// Moves page `id` into `parent_id` (`null`: the top), before its child
    /// `before_id` (else last); `false`, and nothing moved, when that would
    /// put it inside itself or there is no page `id`.
    pub fn move_to(
        id: String,
        parent_id: Option<String>,
        before_id: Option<String>,
        sys: System,
    ) -> Result<bool, String> {
        change_index(&sys, |index, files| {
            Ok(tree::move_to(
                index,
                files,
                &id,
                parent_id.as_deref(),
                before_id.as_deref(),
            ))
        })
    }

    /// Stars or unstars page `id`.
    pub fn set_starred(id: String, starred: bool, sys: System) -> Result<(), String> {
        change_index(&sys, |index, _| tree::set_starred(index, &id, starred))
    }

    /// Deletes page `id` and everything inside it, with their documents;
    /// pages among them that are open are closed.
    pub async fn delete(id: String, sys: System) -> Result<(), String> {
        let workspace = workspace(&sys)?;
        blocking(move || {
            let mut opened = lock(&workspace);
            crate::schema::check_writable(&opened.index)?;
            let before = opened.index.transact().snapshot();
            let gone = tree::remove(&opened.index, &opened.files()?, &id)?;
            // The index first, as the store does: a document left behind by
            // a failure below is unseen, an index entry without one isn't.
            save_index(&opened, &before)?;
            for page in &gone {
                opened.pages.remove(page);
                opened.store.remove(&opened.page_name(page))?;
                links::remove_link(&opened.store, page)?;
                crate::device::forget_page_links(&opened.store, &opened.entry.id, page)?;
            }
            Ok(())
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Calls `listener` after every change to the index (`change`, the one
    /// event): a page made, renamed, moved, starred, deleted or edited,
    /// until the returned function is called or what called `on` goes.
    pub fn on(event: String, listener: Callback<()>, cx: CallCx<'_>) -> Result<Stop, String> {
        if event != "change" {
            return Err(format!("no Pages event `{event}`"));
        }
        let (sender, mut receiver) = tokio::sync::mpsc::unbounded_channel::<()>();
        lock(listeners()).push(sender);
        // Stopping drops the listener and closes the receiver, so the
        // sender is dropped at the next change.
        let held = Rc::new(RefCell::new(Some(listener)));
        let listening = Rc::clone(&held);
        cx.start(async move {
            while receiver.recv().await.is_some() {
                // Several changes before JS's next turn are one call.
                while receiver.try_recv().is_ok() {}
                let Some(listener) = listening.borrow().clone() else {
                    return;
                };
                listener.post(());
            }
        });
        Ok(Stop::new(move || drop(held.take())))
    }

    /// Links page `id` to opened file `path`, as it was read, and makes the
    /// page that file's working copy (it leaves the tree for "Open files");
    /// `saved` is the page's Typst source right after the file went into
    /// it. A page or file linked before loses that link.
    pub async fn link_opened(
        id: String,
        path: String,
        saved: String,
        sys: System,
    ) -> Result<(), String> {
        let disk = crate::files::known(&path)?;
        let workspace = workspace(&sys)?;
        blocking(move || {
            let opened = lock(&workspace);
            if !tree::exists(&opened.index, &id) {
                return Err(format!("there is no page {id}"));
            }
            links::set_link(&opened.store, &id, &links::Link { path, disk, saved })?;
            // The page left the tree here; the index didn't change.
            lock(listeners()).retain(|listener| listener.send(()).is_ok());
            Ok(())
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// The file page `id` is linked to, when it is.
    pub async fn link_of(id: String, sys: System) -> Result<Option<FileLink>, String> {
        let workspace = workspace(&sys)?;
        blocking(move || {
            let opened = lock(&workspace);
            Ok(links::link(&opened.store, &id)?.map(|link| FileLink {
                path: link.path,
                saved: link.saved,
            }))
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// The page linked to opened file `path`, when one is, and whether the
    /// file changed on disk since that page last read or wrote it.
    pub async fn page_of_path(path: String, sys: System) -> Result<Option<LinkedPage>, String> {
        let now = crate::files::known(&path)?;
        let workspace = workspace(&sys)?;
        blocking(move || {
            let opened = lock(&workspace);
            let Some(page_id) = linked_page(&opened, &path)? else {
                return Ok(None);
            };
            let changed = links::link(&opened.store, &page_id)?
                .and_then(|link| link.disk)
                .is_some_and(|disk| Some(disk) != now);
            Ok(Some(LinkedPage { page_id, changed }))
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// The page linked to opened file `path`, made from the file (its text
    /// and files) when there is none; it is listed under "Open files" and
    /// stays out of the tree. A page linked before that has no unsaved
    /// changes takes the file's content when the file changed since; one
    /// with unsaved changes keeps them, and saving it is refused until
    /// forced (`Files.check` says `"changed"`). Returns the page's id.
    pub async fn link_page(path: String, sys: System) -> Result<String, String> {
        crate::files::known(&path)?;
        let workspace = workspace(&sys)?;
        blocking(move || {
            // Read and parsed before the workspace's lock: the UI's thread
            // takes it to edit.
            let contents = crate::files::contents(&path)?;
            let disk = crate::files::known(&path)?;
            let filling = Filling::of(&contents);
            let opened = lock(&workspace);
            let linked = link_file(&opened, &path, &contents.title, &filling, disk, now_millis())?;
            note_taken_files(&opened.store, &linked, &path, &contents.files)?;
            if let Some(kept) = linked.keep_known {
                crate::files::set_known(&path, kept);
            }
            Ok(linked.page_id)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Makes a workspace page from Typst `source` and its `files` (an
    /// import): at the end of the top level, linked to nothing, titled by its
    /// template's `title` when it has one, else `title`, and following its
    /// content from then on. Returns its id.
    pub async fn import(
        title: String,
        source: String,
        files: Vec<crate::files::DocumentFile>,
        sys: System,
    ) -> Result<String, String> {
        let workspace = workspace(&sys)?;
        blocking(move || {
            let files = files
                .into_iter()
                .map(|file| Ok((page_file_path(&file.path)?, file.data)))
                .collect::<Result<Vec<_>, String>>()?;
            // Parsed before the workspace's lock: the UI's thread takes it to edit.
            let filling = Filling::of(&crate::files::Contents {
                title: title.clone(),
                source,
                files,
            });
            let opened = lock(&workspace);
            import_page(&opened, &title, &filling, now_millis())
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Replaces linked page `id`'s content with its file's as it is on disk
    /// now, dropping the page's unsaved edits ("load theirs" when the file
    /// changed under them); the page is linked to the file as it is now.
    /// Open the page again afterwards: the editor's copy is stale, and edits
    /// aren't written until the page is checked again.
    pub async fn reload_linked(id: String, sys: System) -> Result<(), String> {
        let workspace = workspace(&sys)?;
        blocking(move || {
            let path = {
                let opened = lock(&workspace);
                links::link(&opened.store, &id)?
                    .ok_or_else(|| format!("page {id} isn't linked to a file"))?
                    .path
            };
            // Read and parsed before the workspace's lock: the UI's thread
            // takes it to edit.
            crate::files::reread(&path)?;
            let contents = crate::files::contents(&path)?;
            let disk = crate::files::known(&path)?;
            let filling = Filling::of(&contents);
            let mut opened = lock(&workspace);
            refill(&opened, &id, &path, &filling, disk)?;
            if !crate::files::is_mycel(std::path::Path::new(&path)) {
                links::replace_link_files(&opened.store, &id, &contents.files)?;
            }
            if let Some((_, writable)) = opened.pages.get_mut(&id) {
                *writable = false;
            }
            Ok(())
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Lets page `id`'s title follow its content again: its template's `title`,
    /// else its first heading or text, else `auto_title`, else "Untitled".
    pub async fn follow_content(
        id: String,
        auto_title: Option<String>,
        sys: System,
    ) -> Result<(), String> {
        let workspace = workspace(&sys)?;
        blocking(move || {
            let opened = lock(&workspace);
            let from_content = match opened.pages.get(&id) {
                Some((doc, _)) => content_title(doc),
                None => content_title(&opened.store.load(&opened.page_name(&id))?),
            };
            let title = from_content
                .or(auto_title)
                .unwrap_or_else(|| "Untitled".into());
            let before = opened.index.transact().snapshot();
            tree::follow_content(&opened.index, &id, &title, now_millis())?;
            save_index(&opened, &before).map(drop)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Stores `data` in the workspace's asset store and gives its content key
    /// (SHA-256 in hex, as main's `assetKey`).
    pub async fn put_asset(data: Vec<u8>, sys: System) -> Result<String, String> {
        let workspace = workspace(&sys)?;
        blocking(move || {
            let key = lock(&workspace).store.put_asset(&data)?;
            // Being added to a page: a collection meanwhile keeps it.
            lock(storing()).insert(key.clone(), std::time::Instant::now());
            Ok(key)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Asset `key`'s bytes, or nothing when there is no such asset.
    pub async fn get_asset(key: String, sys: System) -> Result<Option<Vec<u8>>, String> {
        let workspace = workspace(&sys)?;
        blocking(move || lock(&workspace).store.asset(&key))
            .await
            .map_err(|e| e.to_string())?
    }

    /// The pages that are working copies of files on disk ("Open files"),
    /// by file name.
    pub async fn opened_pages(sys: System) -> Result<Vec<PageInfo>, String> {
        let workspace = workspace(&sys)?;
        blocking(move || {
            let opened = lock(&workspace);
            Ok(tree::opened_files(&opened.index, &opened.files()?))
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Page `id`'s files (`image("pic.png")`, `#include "ch1.typ"`), by
    /// path: text kept in the page (`"source"`) or bytes in the asset store
    /// (`"asset"`).
    pub async fn files(id: String, sys: System) -> Result<Vec<PageFile>, String> {
        let workspace = workspace(&sys)?;
        blocking(move || {
            let opened = lock(&workspace);
            with_page(&opened, &id, |doc| page_file_list(&opened.store, doc))
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// File `path` of page `id`, or `null` when the page has none there.
    pub async fn read_file(id: String, path: String, sys: System) -> Result<Option<Vec<u8>>, String> {
        let path = page_file_path(&path)?;
        let workspace = workspace(&sys)?;
        blocking(move || {
            let opened = lock(&workspace);
            with_page(&opened, &id, |doc| read_page_file(&opened.store, doc, &path))
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Adds or replaces file `path` of page `id`: text files under 1 MiB
    /// are kept in the page as sources, others as assets (the store's
    /// `sourceText`). The engine showing the page gets it.
    pub async fn write_file(
        id: String,
        path: String,
        data: Vec<u8>,
        sys: System,
    ) -> Result<(), String> {
        let path = page_file_path(&path)?;
        let workspace = workspace(&sys)?;
        blocking(move || {
            let engine = {
                let opened = lock(&workspace);
                change_page(&opened, &id, |doc| write_page_file(&opened.store, doc, &path, &data))?;
                opened.engines.get(&id).copied()
            };
            match engine {
                Some(engine_id) => crate::files::give_one(engine_id, &path, data),
                None => Ok(()),
            }
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Replaces UTF-16 offsets `from`..`to` (JavaScript string indices) of
    /// text file `path` of page `id` with `insert`, as one delete and one
    /// insert in the file's `Y.Text`, so an edit made elsewhere meanwhile
    /// merges with it (main's `SourceFileView.vue`). The engine showing the
    /// page gets the new text.
    ///
    /// # Errors
    /// When `path` isn't a text file of the page (an asset, a chapter kept
    /// as blocks, no file), when the offsets are past its end, reversed or
    /// inside a character, or when the page can't be read or saved.
    pub async fn edit_file(
        id: String,
        path: String,
        from: u32,
        to: u32,
        insert: String,
        sys: System,
    ) -> Result<(), String> {
        let path = page_file_path(&path)?;
        let workspace = workspace(&sys)?;
        blocking(move || {
            let (text, engine) = {
                let opened = lock(&workspace);
                let text = change_page(&opened, &id, |doc| edit_page_file(doc, &path, from, to, &insert))?;
                (text, opened.engines.get(&id).copied())
            };
            match engine {
                Some(engine_id) => crate::files::give_one(engine_id, &path, text.into_bytes()),
                None => Ok(()),
            }
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Renames file `from` of page `id` to `to`; `false`, and nothing
    /// renamed, when the page has a file at `to` already.
    pub async fn rename_file(
        id: String,
        from: String,
        to: String,
        sys: System,
    ) -> Result<bool, String> {
        let (from, to) = (page_file_path(&from)?, page_file_path(&to)?);
        let workspace = workspace(&sys)?;
        blocking(move || {
            let (renamed, engine) = {
                let opened = lock(&workspace);
                let renamed = change_page(&opened, &id, |doc| rename_page_file(doc, &from, &to))?;
                (renamed, opened.engines.get(&id).copied())
            };
            if let (true, Some(engine_id)) = (renamed, engine) {
                let bytes = {
                    let opened = lock(&workspace);
                    with_page(&opened, &id, |doc| read_page_file(&opened.store, doc, &to))?
                };
                crate::files::take_one(engine_id, &from)?;
                if let Some(bytes) = bytes {
                    crate::files::give_one(engine_id, &to, bytes)?;
                }
            }
            Ok(renamed)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Removes file `path` from page `id`; its bytes stay in the asset
    /// store until [`Pages::collect_assets`].
    pub async fn remove_file(id: String, path: String, sys: System) -> Result<(), String> {
        let path = page_file_path(&path)?;
        let workspace = workspace(&sys)?;
        blocking(move || {
            let engine = {
                let opened = lock(&workspace);
                change_page(&opened, &id, |doc| {
                    remove_page_file(doc, &path);
                    Ok(())
                })?;
                opened.engines.get(&id).copied()
            };
            match engine {
                Some(engine_id) => crate::files::take_one(engine_id, &path),
                None => Ok(()),
            }
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Deletes the assets nothing stored refers to any more: no page of any
    /// workspace, no library package or font. Returns how many went. An
    /// asset `put_asset` stored in the last ten minutes that nothing names
    /// yet is being added to a page, and stays (main's `storing`).
    pub async fn collect_assets(sys: System) -> Result<u32, String> {
        let workspace = workspace(&sys)?;
        blocking(move || {
            // Under the lock throughout: an edit between the scan and the
            // deletes could refer to an asset just counted as unused.
            let opened = lock(&workspace);
            collect_assets(&opened.store, being_added)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// The existing pages page `id` links to (`mycel://page/` links in its
    /// content), as last indexed.
    pub async fn links_from(id: String, sys: System) -> Result<Vec<PageInfo>, String> {
        let workspace = workspace(&sys)?;
        blocking(move || {
            let opened = lock(&workspace);
            linked_pages(&opened, &id, true)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// The pages whose content links to page `id` (not `id` itself), by
    /// title. Pages not opened since links were indexed are read once.
    pub async fn linked_from(id: String, sys: System) -> Result<Vec<PageInfo>, String> {
        let workspace = workspace(&sys)?;
        blocking(move || {
            let opened = lock(&workspace);
            linked_pages(&opened, &id, false)
        })
        .await
        .map_err(|e| e.to_string())?
    }
}

/// The open workspace (opened now if it isn't yet).
pub(crate) fn handle(sys: &System) -> Result<Handle, String> {
    workspace(sys)
}

/// Writes updates other devices made to documents of workspace
/// `workspace`, when it is the one `handle` holds: the index's into memory
/// too (its listeners are told); a page's only to the store, as an open
/// page's editor goes on from what it shows until it is opened again.
/// Returns the documents placed (a page the index doesn't name can't be
/// yet) and the ids of the pages changed.
pub(crate) fn apply_remote(
    handle: &Handle,
    workspace: &str,
    updates: &[(mycel_sync::DocId, &[u8])],
) -> Result<(Vec<mycel_sync::DocId>, Vec<String>), String> {
    let opened = lock(handle);
    if opened.entry.id != workspace {
        return Ok((Vec::new(), Vec::new()));
    }
    let prefix = crate::names::workspace_prefix(workspace);
    let index_id = crate::sync::doc_id("index");
    let index_name = crate::names::index(workspace);
    let (mut done, mut pages) = (Vec::new(), Vec::new());
    for (_, data) in updates.iter().filter(|(doc, _)| *doc == index_id) {
        let update = yrs::Update::decode_v1(data).map_err(|e| format!("index: {e}"))?;
        opened
            .index
            .transact_mut()
            .apply_update(update)
            .map_err(|e| format!("index: {e}"))?;
        opened.store.append_raw(&index_name, data)?;
        done.push(index_id);
    }
    if updates.iter().any(|(doc, _)| *doc != index_id) {
        let named: HashMap<mycel_sync::DocId, String> = page_ids(&opened.index)
            .into_iter()
            .filter_map(|id| {
                let name = opened.page_name(&id);
                let relative = name.strip_prefix(&prefix)?;
                Some((crate::sync::doc_id(relative), id))
            })
            .collect();
        for (doc, data) in updates.iter().filter(|(doc, _)| *doc != index_id) {
            let Some(id) = named.get(doc) else {
                continue;
            };
            opened.store.append_raw(&opened.page_name(id), data)?;
            done.push(*doc);
            if !pages.contains(id) {
                pages.push(id.clone());
            }
        }
    }
    if done.contains(&index_id) {
        lock(listeners()).retain(|listener| listener.send(()).is_ok());
        // The updates are in the store already: a library that can't be
        // read now is read again on the next update or reopen.
        if let Err(error) = crate::library::reload(&opened.store, workspace, &opened.index) {
            log::warn!("sync: couldn't reload the library: {error}");
        }
    }
    Ok((done, pages))
}

/// The ids of every page the index names.
fn page_ids(index: &Doc) -> Vec<String> {
    let txn = index.transact();
    txn.get_map("pages")
        .map(|pages| pages.keys(&txn).map(str::to_owned).collect())
        .unwrap_or_default()
}

/// The open workspace, if one is open.
pub(crate) fn current() -> Option<Handle> {
    lock(&WORKSPACE).clone()
}

/// Runs `f` on open workspace `workspace`: the store, its registry entry and
/// its index; when `f` changed the index, it is saved and its listeners told.
pub(crate) fn with_open<T>(
    workspace: &Handle,
    f: impl FnOnce(&Store, &crate::workspaces::WorkspaceEntry, &Doc) -> Result<T, String>,
) -> Result<T, String> {
    let opened = lock(workspace);
    let before = opened.index.transact().snapshot();
    let result = f(&opened.store, &opened.entry, &opened.index)?;
    save_index(&opened, &before)?;
    Ok(result)
}

/// The page of this workspace linked to the file at `path`, when one is: a
/// file linked to another workspace's page isn't linked here.
fn linked_page(opened: &Opened, path: &str) -> Result<Option<String>, String> {
    let Some(id) = links::page_for_path(&opened.store, path)? else {
        return Ok(None);
    };
    let txn = opened.index.transact();
    let here = txn.get_map("pages").is_some_and(|pages| pages.get(&txn, &id).is_some());
    Ok(here.then_some(id))
}

/// Makes the page of an import (`Workspace::import`): titled by its
/// template's `title` from the start, as its first edit would (a template's
/// starter would otherwise be named after its package until then), else
/// `title`. Returns its id.
fn import_page(opened: &Opened, title: &str, filling: &Filling, now: i64) -> Result<String, String> {
    make_page(
        opened,
        |doc| template_title(doc).unwrap_or_else(|| title.to_owned()),
        |doc| filling.write(&opened.store, doc),
        now,
    )
}

/// Makes a page of the tree at the end of the top level, `fill` giving its
/// document what it holds and `title` its title from it; saves it and the
/// index. Returns its id.
fn make_page(
    opened: &Opened,
    title: impl FnOnce(&Doc) -> String,
    fill: impl FnOnce(&Doc) -> Result<(), String>,
    now: i64,
) -> Result<String, String> {
    let id = new_id()?;
    crate::schema::check_writable(&opened.index)?;
    let doc = ydoc::new_doc();
    fill(&doc)?;
    let title = title(&doc);
    save(&opened.store, &opened.page_name(&id), &doc, &Snapshot::default())?;
    let before = opened.index.transact().snapshot();
    tree::create(&opened.index, &opened.files()?, &id, &title, None, "page", now)?;
    save_index(opened, &before)?;
    record_links(opened, &id, &page_links_of(&doc))?;
    Ok(id)
}

/// A workspace page copied from the page of open workspace `workspace`
/// linked to file `path`, as it is now (edits not saved to the file
/// included, but not those the editor hasn't written yet): its blocks,
/// template and files, linked to nothing. Returns its id.
pub(crate) fn copy_linked(workspace: &Handle, path: &str) -> Result<String, String> {
    let opened = lock(workspace);
    let id = linked_page(&opened, path)?.ok_or_else(|| format!("{path} isn't open as a page"))?;
    let loaded;
    let from = match opened.pages.get(&id) {
        Some((doc, _)) => doc,
        None => {
            loaded = opened.store.load(&opened.page_name(&id))?;
            &loaded
        }
    };
    let state = from.transact().encode_state_as_update_v1(&StateVector::default());
    let title = title_of(&opened.index, &id);
    make_page(
        &opened,
        |_| title,
        |doc| {
            let update = Update::decode_v1(&state).map_err(|e| e.to_string())?;
            doc.transact_mut().apply_update(update).map_err(|e| e.to_string())
        },
        now_millis(),
    )
}

/// Runs `f` on the store with the id of the page of open workspace
/// `workspace` linked to file `path`; an error when no page is.
pub(crate) fn with_linked<T>(
    workspace: &Handle,
    path: &str,
    f: impl FnOnce(&Store, &str) -> Result<T, String>,
) -> Result<T, String> {
    let opened = lock(workspace);
    let id = linked_page(&opened, path)?.ok_or_else(|| format!("{path} isn't open as a page"))?;
    f(&opened.store, &id)
}

/// Moves the link of the page linked to file `from` to `to` (the file was
/// renamed): the page's `file` and the links table follow.
pub(crate) fn move_link(workspace: &Handle, from: &str, to: &str) -> Result<(), String> {
    let opened = lock(workspace);
    let Some(id) = linked_page(&opened, from)? else {
        return Ok(());
    };
    links::move_link(&opened.store, &id, to)?;
    lock(listeners()).retain(|listener| listener.send(()).is_ok());
    Ok(())
}

/// The title and files of the page linked to file `path`, for a `.mycel`
/// save; `None` when no page is.
pub(crate) fn linked_bundle(
    workspace: &Handle,
    path: &str,
) -> Result<Option<(String, Vec<crate::bundle::File>)>, String> {
    let opened = lock(workspace);
    let Some(id) = linked_page(&opened, path)? else {
        return Ok(None);
    };
    let files = match opened.pages.get(&id) {
        Some((doc, _)) => page_files(&opened.store, doc),
        None => page_files(&opened.store, &opened.store.load(&opened.page_name(&id))?),
    };
    Ok(Some((title_of(&opened.index, &id), files)))
}

/// Notes in the link of the page linked to file `path`, if one is, that
/// Mycel wrote `disk` there from the page's Typst `saved`. Nothing to do
/// while the workspace isn't open: then no page was linked this run.
pub(crate) fn note_saved(path: &str, disk: &[u8], saved: &str) -> Result<(), String> {
    let Some(workspace) = lock(&WORKSPACE).clone() else {
        return Ok(());
    };
    let opened = lock(&workspace);
    links::note_written(&opened.store, path, disk, saved)
}

/// A file of a page.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PageFile {
    /// Its path, relative to the page (`pic.png`, `chapters/one.typ`).
    pub path: String,
    /// `"asset"`: bytes in the asset store; `"source"`: text kept in the
    /// page's document.
    pub kind: String,
    /// Its size in bytes.
    pub size: f64,
}

/// `path` as a page file's path: relative, `/`-separated, without `.` or
/// `..` parts (a leading `/`, as Typst writes it, is dropped).
fn page_file_path(path: &str) -> Result<String, String> {
    let parts: Vec<&str> = path
        .trim_start_matches('/')
        .split('/')
        .filter(|part| !part.is_empty() && *part != ".")
        .collect();
    if parts.is_empty() || parts.iter().any(|part| *part == ".." || part.contains('\\')) {
        return Err(format!("{path:?} isn't a file path inside the page"));
    }
    Ok(parts.join("/"))
}

/// Runs `f` on page `id`'s document: the open one, else the stored one.
fn with_page<T>(opened: &Opened, id: &str, f: impl FnOnce(&Doc) -> Result<T, String>) -> Result<T, String> {
    if !tree::exists(&opened.index, id) {
        return Err(format!("there is no page {id}"));
    }
    match opened.pages.get(id) {
        Some((doc, _)) => f(doc),
        None => f(&opened.store.load(&opened.page_name(id))?),
    }
}

/// Runs change `f` on page `id`'s document, then saves what it changed and
/// notes the change in the index. Refused for a page a newer Mycel wrote.
fn change_page<T>(opened: &Opened, id: &str, f: impl FnOnce(&Doc) -> Result<T, String>) -> Result<T, String> {
    with_page(opened, id, |doc| {
        crate::schema::check_writable(doc)?;
        let before = doc.transact().snapshot();
        let result = f(doc)?;
        if save(&opened.store, &opened.page_name(id), doc, &before)? {
            touch(opened, id, None)?;
        }
        Ok(result)
    })
}

/// The text of source `value` (a chapter kept as blocks becomes its Typst).
fn source_of<T: yrs::ReadTxn>(value: &Out, txn: &T) -> Option<String> {
    match value {
        Out::YText(text) => Some(text.get_string(txn)),
        Out::YXmlFragment(fragment) => {
            let json = ydoc::fragment_to_json(fragment, txn);
            serde_json::from_value::<mycel_doc_model::Node>(json)
                .ok()
                .and_then(|node| typst_of(&node).ok())
        }
        _ => None,
    }
}

/// Page document `doc`'s files, by path.
fn page_file_list(store: &Store, doc: &Doc) -> Result<Vec<PageFile>, String> {
    let txn = doc.transact();
    let mut list = Vec::new();
    if let Some(files) = txn.get_map("files") {
        for (path, value) in files.iter(&txn) {
            if let Some(asset) = AssetRef::read(&value) {
                let size = match asset.size {
                    Some(size) => size,
                    None => store.asset_size(&asset.key)?.map_or(0, |size| size.max(0).unsigned_abs()),
                };
                #[expect(clippy::cast_precision_loss, reason = "a file stays far below 2^53 bytes")]
                let size = size as f64;
                list.push(PageFile {
                    path: path.to_owned(),
                    kind: "asset".into(),
                    size,
                });
            }
        }
    }
    if let Some(sources) = txn.get_map("sources") {
        for (path, source) in sources.iter(&txn) {
            if let Some(text) = source_of(&source, &txn) {
                list.push(PageFile {
                    path: path.to_owned(),
                    kind: "source".into(),
                    size: text.len() as f64,
                });
            }
        }
    }
    list.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(list)
}

/// File `path` of page document `doc`: a source's text, or an asset's bytes.
fn read_page_file(store: &Store, doc: &Doc, path: &str) -> Result<Option<Vec<u8>>, String> {
    let txn = doc.transact();
    if let Some(text) = txn
        .get_map("sources")
        .and_then(|sources| sources.get(&txn, path))
        .and_then(|source| source_of(&source, &txn))
    {
        return Ok(Some(text.into_bytes()));
    }
    match txn.get_map("files").and_then(|files| files.get(&txn, path)).as_ref().and_then(AssetRef::read) {
        Some(asset) => store.asset(&asset.key),
        None => Ok(None),
    }
}

/// Puts `data` at `path` in page document `doc`, as a source or an asset.
///
/// A text file the page has already is changed in place, never swapped for
/// a new one: its `Y.Text` gets the difference ([`replace_text`]), and a
/// chapter kept as blocks (the web app converts an opened chapter) gets its
/// blocks updated from the text. Replacing the `sources` entry instead
/// would be one write that wins over everything another device did to the
/// file meanwhile.
fn write_page_file(store: &Store, doc: &Doc, path: &str, data: &[u8]) -> Result<(), String> {
    let files = doc.get_or_insert_map("files");
    let sources = doc.get_or_insert_map("sources");
    match source_text(path, data) {
        Some(text) => {
            let mut txn = doc.transact_mut();
            if files.get(&txn, path).is_some() {
                files.remove(&mut txn, path);
            }
            match sources.get(&txn, path) {
                Some(Out::YText(current)) => replace_text(&mut txn, &current, &text),
                existing => {
                    let blocks = match existing {
                        Some(Out::YXmlFragment(blocks)) => as_chapter_blocks(&text).map(|json| (blocks, json)),
                        _ => None,
                    };
                    match blocks {
                        Some((blocks, json)) => ydoc::update_fragment(&mut txn, &blocks, &json),
                        None => {
                            sources.insert(&mut txn, path, yrs::TextPrelim::new(text.as_str()));
                        }
                    }
                }
            }
        }
        None => {
            let asset = put_asset_ref(store, data)?;
            let mut txn = doc.transact_mut();
            if sources.get(&txn, path).is_some() {
                sources.remove(&mut txn, path);
            }
            files.insert(&mut txn, path, asset.value());
        }
    }
    Ok(())
}

/// Makes `text` hold `wanted` by replacing only the stretch that differs
/// (lib0's `simpleDiffString`, as an edit typed there would): one delete
/// and one insert, which merge with edits made elsewhere.
fn replace_text(txn: &mut yrs::TransactionMut, text: &yrs::TextRef, wanted: &str) {
    use yrs::Text as _;
    let now = text.get_string(txn);
    let (index, removed, inserted) = ydoc::simple_diff(&now, wanted);
    if removed > 0 {
        text.remove_range(txn, index, removed);
    }
    if !inserted.is_empty() {
        text.insert(txn, index, &inserted);
    }
}

/// Chapter `text` as the blocks a chapter kept as blocks holds, when they
/// can hold all of it: not when it sets up a template (blocks keep no
/// document attributes).
fn as_chapter_blocks(text: &str) -> Option<Value> {
    let node = mycel_doc_model::from_typst(text);
    if !node.attrs.is_empty() {
        return None;
    }
    serde_json::to_value(&node).ok()
}

/// Replaces UTF-16 offsets `from`..`to` of text file `path` of page
/// document `doc` with `insert` (one delete, one insert, one transaction);
/// the file's new text.
fn edit_page_file(doc: &Doc, path: &str, from: u32, to: u32, insert: &str) -> Result<String, String> {
    use yrs::Text as _;
    // Offsets go to yrs as they are: the documents count UTF-16 units, as
    // Yjs does (`ydoc::options`).
    if doc.offset_kind() != yrs::OffsetKind::Utf16 {
        return Err(format!("{path} can't be edited in place: its page doesn't count text in UTF-16"));
    }
    let sources = doc.get_or_insert_map("sources");
    let mut txn = doc.transact_mut();
    let Some(Out::YText(text)) = sources.get(&txn, path) else {
        return Err(format!("{path} isn't a text file of the page"));
    };
    let current = text.get_string(&txn);
    let (Some(start), Some(end)) = (utf16_boundary(&current, from), utf16_boundary(&current, to)) else {
        return Err(format!("{from}..{to} isn't a stretch of {path}'s text"));
    };
    if start > end {
        return Err(format!("{from}..{to} isn't a stretch of {path}'s text"));
    }
    if to > from {
        text.remove_range(&mut txn, from, to - from);
    }
    if !insert.is_empty() {
        text.insert(&mut txn, from, insert);
    }
    Ok(format!("{}{insert}{}", &current[..start], &current[end..]))
}

/// The byte index of UTF-16 offset `offset` in `text`; `None` past its end
/// or inside a character (between a surrogate pair's halves).
fn utf16_boundary(text: &str, offset: u32) -> Option<usize> {
    let mut units = 0_u32;
    for (index, ch) in text.char_indices() {
        if units == offset {
            return Some(index);
        }
        if units > offset {
            return None;
        }
        units += u32::try_from(ch.len_utf16()).ok()?;
    }
    (units == offset).then_some(text.len())
}

/// Moves page document `doc`'s file `from` to `to`; `false` when `to` is
/// taken.
fn rename_page_file(doc: &Doc, from: &str, to: &str) -> Result<bool, String> {
    let files = doc.get_or_insert_map("files");
    let sources = doc.get_or_insert_map("sources");
    let mut txn = doc.transact_mut();
    if files.get(&txn, to).is_some() || sources.get(&txn, to).is_some() {
        return Ok(false);
    }
    if let Some(key) = files.get(&txn, from) {
        let Out::Any(key) = key else {
            return Err(format!("{from} isn't a file of the page"));
        };
        files.remove(&mut txn, from);
        files.insert(&mut txn, to, key);
        return Ok(true);
    }
    match sources.get(&txn, from) {
        Some(Out::YText(text)) => {
            let text = text.get_string(&txn);
            sources.remove(&mut txn, from);
            sources.insert(&mut txn, to, yrs::TextPrelim::new(text.as_str()));
        }
        Some(Out::YXmlFragment(fragment)) => {
            // A chapter kept as blocks stays blocks.
            let blocks = ydoc::fragment_to_json(&fragment, &txn);
            sources.remove(&mut txn, from);
            let moved = sources.insert(&mut txn, to, yrs::XmlFragmentPrelim::default());
            ydoc::update_fragment(&mut txn, &moved, &blocks);
        }
        _ => return Err(format!("{from} isn't a file of the page")),
    }
    Ok(true)
}

/// Removes file `path` from page document `doc`.
fn remove_page_file(doc: &Doc, path: &str) {
    let files = doc.get_or_insert_map("files");
    let sources = doc.get_or_insert_map("sources");
    let mut txn = doc.transact_mut();
    files.remove(&mut txn, path);
    sources.remove(&mut txn, path);
}

/// The files of the workspace page open in engine `engine_id`, if one is.
pub(crate) fn engine_page_files(workspace: &Handle, engine_id: u32) -> Result<Vec<crate::bundle::File>, String> {
    let opened = lock(workspace);
    let Some(id) = opened
        .engines
        .iter()
        .find(|(_, engine)| **engine == engine_id)
        .map(|(id, _)| id.clone())
    else {
        return Ok(Vec::new());
    };
    let mut files = with_page(&opened, &id, |doc| Ok(page_files(&opened.store, doc)))?;
    // A page linked to a `.mycel` file takes the packages it carries along.
    if let Some(link) = links::link(&opened.store, &id)? {
        files.extend(crate::files::carried_packages(&link.path)?);
    }
    Ok(files)
}

/// Every asset key (64 lowercase hex digits) in `text`.
fn asset_keys_in(text: &str, keys: &mut std::collections::HashSet<String>) {
    let bytes = text.as_bytes();
    let mut start = 0;
    while start < bytes.len() {
        let run = bytes[start..]
            .iter()
            .take_while(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(b))
            .count();
        if run == 64 {
            keys.insert(text[start..start + 64].to_owned());
        }
        start += run.max(1);
    }
}

/// Every asset key a JSON value holds, anywhere in it.
fn asset_keys_in_json(value: &Value, keys: &mut std::collections::HashSet<String>) {
    match value {
        Value::String(text) => asset_keys_in(text, keys),
        Value::Array(items) => items.iter().for_each(|item| asset_keys_in_json(item, keys)),
        Value::Object(map) => map.values().for_each(|item| asset_keys_in_json(item, keys)),
        _ => {}
    }
}

/// Every asset key the stored document `doc` holds: in its maps' values
/// (page files, library packages and fonts) and its blocks.
pub(crate) fn asset_keys_of(doc: &Doc, keys: &mut std::collections::HashSet<String>) {
    fn walk<T: yrs::ReadTxn>(value: &Out, txn: &T, keys: &mut std::collections::HashSet<String>) {
        match value {
            Out::Any(any) => asset_keys_in_json(&ydoc::any_to_json(any), keys),
            Out::YMap(map) => map.iter(txn).for_each(|(_, value)| walk(&value, txn, keys)),
            Out::YArray(array) => yrs::Array::iter(array, txn).for_each(|value| walk(&value, txn, keys)),
            Out::YXmlFragment(fragment) => {
                asset_keys_in_json(&ydoc::fragment_to_json(fragment, txn), keys);
            }
            _ => {}
        }
    }
    let txn = doc.transact();
    // A loaded document's roots have no type until asked for one by name:
    // the blocks are the one fragment, every other root is a map.
    let names: Vec<String> = txn.root_refs().map(|(name, _)| name.to_owned()).collect();
    for name in names {
        if name == "default" {
            if let Some(fragment) = txn.get_xml_fragment(name.as_str()) {
                walk(&Out::YXmlFragment(fragment), &txn, keys);
            }
        } else if let Some(map) = txn.get_map(name.as_str()) {
            walk(&Out::YMap(map), &txn, keys);
        }
    }
}

/// How long an asset stored with `put_asset` counts as being added: the
/// caller is still putting it in a page (main's `storing` set).
const STORING_FOR: std::time::Duration = std::time::Duration::from_secs(10 * 60);

/// The assets `put_asset` stored lately, with when: main's `storing`, which
/// `collect_assets` keeps. Rust can't tell when the caller has put one in a
/// page, so each counts as being added for [`STORING_FOR`], or until a
/// collection finds a document naming it.
fn storing() -> &'static Mutex<HashMap<String, std::time::Instant>> {
    static STORING: std::sync::OnceLock<Mutex<HashMap<String, std::time::Instant>>> = std::sync::OnceLock::new();
    STORING.get_or_init(Default::default)
}

/// The keys `put_asset` stored lately that are still being added.
fn being_added(used: &std::collections::HashSet<String>) -> std::collections::HashSet<String> {
    let mut storing = lock(storing());
    storing.retain(|key, at| !used.contains(key) && at.elapsed() < STORING_FOR);
    storing.keys().cloned().collect()
}

/// Deletes the assets in `store` no stored document refers to, but those in
/// `keep` (being added); returns how many went. Every document counts (every
/// workspace's pages and index), so a key is kept whenever anything still
/// names it.
fn collect_assets(store: &Store, keep: impl Fn(&std::collections::HashSet<String>) -> std::collections::HashSet<String>) -> Result<u32, String> {
    sweep_assets(store, store.asset_keys()?, keep)
}

/// Deletes the assets among `candidates` no stored document refers to, but
/// those in `keep`; returns how many went.
fn sweep_assets(
    store: &Store,
    candidates: impl IntoIterator<Item = String>,
    keep: impl Fn(&std::collections::HashSet<String>) -> std::collections::HashSet<String>,
) -> Result<u32, String> {
    let mut used = std::collections::HashSet::new();
    for name in store.names()? {
        asset_keys_of(&store.load(&name)?, &mut used);
    }
    used.extend(keep(&used));
    let mut deleted = 0;
    for key in candidates {
        if !used.contains(&key) && store.asset_size(&key)?.is_some() {
            store.delete_asset(&key)?;
            deleted += 1;
        }
    }
    Ok(deleted)
}

/// The title page document `doc` gives itself ([`page_title`]): its
/// template's `title`, else its first heading or text.
fn content_title(doc: &Doc) -> Option<String> {
    if let Some(title) = template_title(doc) {
        return Some(title);
    }
    let txn = doc.transact();
    let blocks = txn.get_xml_fragment("default")?;
    auto_title(&ydoc::fragment_to_json(&blocks, &txn))
}

/// Typst text files bigger than this stay assets, as the store's
/// `MAX_SOURCE_BYTES`.
const MAX_SOURCE_BYTES: usize = 1024 * 1024;

/// Extensions a page keeps as editable text (its `sources`), as the store's
/// `SOURCE_EXTENSIONS`.
const SOURCE_EXTENSIONS: [&str; 11] = [
    "typ", "bib", "yml", "yaml", "csv", "tsv", "json", "toml", "txt", "md", "xml",
];

/// The text of file `path` when the page keeps it as a source: a source
/// extension, at most [`MAX_SOURCE_BYTES`] and UTF-8 (the store's
/// `sourceText`); else it is an asset.
fn source_text(path: &str, bytes: &[u8]) -> Option<String> {
    let name = path.rsplit('/').next().unwrap_or(path);
    let (stem, extension) = name.rsplit_once('.')?;
    if stem.is_empty()
        || !SOURCE_EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str())
        || bytes.len() > MAX_SOURCE_BYTES
    {
        return None;
    }
    String::from_utf8(bytes.to_vec()).ok()
}

/// A document as a page document holds it, ready to write: worked out
/// before taking the workspace's lock.
struct Filling {
    /// The blocks, as Yjs holds them (no document attributes).
    blocks: Value,
    /// The document's attributes (its template), for the `attrs` map.
    attrs: JsonMap<String, Value>,
    /// Text files, for the `sources` map.
    sources: Vec<(String, String)>,
    /// Other files, for the asset store and the `files` map.
    assets: Vec<crate::bundle::File>,
}

impl Filling {
    fn of(contents: &crate::files::Contents) -> Self {
        let mut node = mycel_doc_model::from_typst(&contents.source);
        let attrs = std::mem::take(&mut node.attrs);
        let blocks = serde_json::to_value(&node).unwrap_or_else(|_| {
            serde_json::json!({ "type": "doc", "content": [] })
        });
        let (mut sources, mut assets) = (Vec::new(), Vec::new());
        for (path, bytes) in &contents.files {
            match source_text(path, bytes) {
                Some(text) => sources.push((path.clone(), text)),
                None => assets.push((path.clone(), bytes.clone())),
            }
        }
        Self {
            blocks,
            attrs,
            sources,
            assets,
        }
    }

    /// Makes page document `doc` hold this document, replacing what it held
    /// (its blocks, attributes and files); its binary files go to `store`'s
    /// assets.
    fn write(&self, store: &Store, doc: &Doc) -> Result<(), String> {
        let keys = self
            .assets
            .iter()
            .map(|(path, bytes)| Ok((path.as_str(), put_asset_ref(store, bytes)?)))
            .collect::<Result<Vec<_>, String>>()?;
        let fragment = doc.get_or_insert_xml_fragment("default");
        let attrs = doc.get_or_insert_map("attrs");
        let files = doc.get_or_insert_map("files");
        let sources = doc.get_or_insert_map("sources");
        let mut txn = doc.transact_mut();
        ydoc::update_fragment(&mut txn, &fragment, &self.blocks);
        attrs.clear(&mut txn);
        for (key, value) in &self.attrs {
            attrs.insert(&mut txn, key.as_str(), ydoc::json_to_any(value));
        }
        files.clear(&mut txn);
        for (path, asset) in keys {
            files.insert(&mut txn, path, asset.value());
        }
        sources.clear(&mut txn);
        for (path, text) in &self.sources {
            sources.insert(&mut txn, path.as_str(), yrs::TextPrelim::new(text.as_str()));
        }
        Ok(())
    }
}

/// What [`link_file`] did.
struct Linked {
    page_id: String,
    /// The bytes Mycel should know the file by from now on, when they aren't
    /// the ones just read: the page's own, while it has unsaved changes and
    /// the file changed too.
    keep_known: Option<Option<Vec<u8>>>,
    /// The page was made or refilled from the file just now.
    filled: bool,
}

/// Finds or makes the page linked to file `path` (titled `title`, holding
/// `filling`, `disk` its bytes as just read): `Pages::link_page` on an open
/// workspace.
fn link_file(
    opened: &Opened,
    path: &str,
    title: &str,
    filling: &Filling,
    disk: Option<Vec<u8>>,
    now: i64,
) -> Result<Linked, String> {
    let existing = match linked_page(opened, path)? {
        Some(id) if tree::exists(&opened.index, &id) => {
            links::link(&opened.store, &id)?.map(|link| (link, id))
        }
        _ => None,
    };
    let before = opened.index.transact().snapshot();
    let Some((link, page_id)) = existing else {
        // No page, or a stale link to a deleted one (replaced here).
        crate::schema::check_writable(&opened.index)?;
        let page_id = new_id()?;
        tree::create(&opened.index, &opened.files()?, &page_id, title, None, "page", now)?;
        let doc = ydoc::new_doc();
        filling.write(&opened.store, &doc)?;
        save(&opened.store, &opened.page_name(&page_id), &doc, &Snapshot::default())?;
        let saved = typst_of(&page_node(&doc)?)?;
        links::set_link(
            &opened.store,
            &page_id,
            &links::Link {
                path: path.to_owned(),
                disk,
                saved,
            },
        )?;
        save_index(opened, &before)?;
        return Ok(Linked {
            page_id,
            keep_known: None,
            filled: true,
        });
    };
    if link.disk == disk {
        return Ok(Linked {
            page_id,
            keep_known: None,
            filled: false,
        });
    }
    let loaded;
    let doc = match opened.pages.get(&page_id) {
        Some((doc, _)) => doc,
        None => {
            loaded = opened.store.load(&opened.page_name(&page_id))?;
            &loaded
        }
    };
    if typst_of(&page_node(doc)?)? != link.saved {
        // Both changed: the page keeps its edits and Mycel the file's old
        // bytes, so the conflict shows instead of a silent overwrite.
        return Ok(Linked {
            page_id,
            keep_known: Some(link.disk),
            filled: false,
        });
    }
    refill(opened, &page_id, path, filling, disk)?;
    Ok(Linked {
        page_id,
        keep_known: None,
        filled: true,
    })
}

/// After [`link_file`] linked `.typ` file `path`: a page made or refilled
/// from it knows the `files` it took as just read, so a save can tell an
/// outside change from Mycel's own. A page that kept its content knows only
/// what it knew: noting disk bytes it never read would let a save overwrite
/// them without asking.
fn note_taken_files(store: &Store, linked: &Linked, path: &str, files: &[(String, Vec<u8>)]) -> Result<(), String> {
    if !linked.filled || crate::files::is_mycel(std::path::Path::new(path)) {
        return Ok(());
    }
    links::replace_link_files(store, &linked.page_id, files)
}

/// Replaces linked page `page_id`'s content with `filling` (file `path`'s,
/// `disk` its bytes as just read), unsaved edits and all, and links it to
/// the file as it is now.
fn refill(opened: &Opened, page_id: &str, path: &str, filling: &Filling, disk: Option<Vec<u8>>) -> Result<(), String> {
    let loaded;
    let doc = match opened.pages.get(page_id) {
        Some((doc, _)) => doc,
        None => {
            loaded = opened.store.load(&opened.page_name(page_id))?;
            &loaded
        }
    };
    crate::schema::check_writable(doc)?;
    let doc_before = doc.transact().snapshot();
    filling.write(&opened.store, doc)?;
    save(&opened.store, &opened.page_name(page_id), doc, &doc_before)?;
    record_links(opened, page_id, &page_links_of(doc))?;
    let saved = typst_of(&page_node(doc)?)?;
    links::set_link(
        &opened.store,
        page_id,
        &links::Link {
            path: path.to_owned(),
            disk,
            saved,
        },
    )
}

/// A page's link to a file on disk.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct FileLink {
    /// The file's absolute path.
    pub path: String,
    /// The page's Typst source when Mycel last read or wrote the file: the
    /// page has unsaved changes while its source differs.
    pub saved: String,
}

/// The page linked to a file.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct LinkedPage {
    pub page_id: String,
    /// The file changed on disk since Mycel last read or wrote it.
    pub changed: bool,
}

/// Runs `change` on the open workspace's index (with where this device's
/// open-file pages' files are, [`tree`]) and saves what it changed, telling
/// the listeners. Refused when a newer Mycel wrote the index.
fn change_index<T>(
    sys: &System,
    change: impl FnOnce(&Doc, &HashMap<String, String>) -> Result<T, String>,
) -> Result<T, String> {
    let workspace = workspace(sys)?;
    let opened = lock(&workspace);
    crate::schema::check_writable(&opened.index)?;
    let files = opened.files()?;
    let before = opened.index.transact().snapshot();
    let result = change(&opened.index, &files)?;
    save_index(&opened, &before)?;
    Ok(result)
}

/// Runs `f` on open workspace `workspace`'s store and index; when `f`
/// changed the index, it is saved and its listeners told.
pub(crate) fn with_index<T>(
    workspace: &Handle,
    f: impl FnOnce(&Store, &Doc) -> Result<T, String>,
) -> Result<T, String> {
    let opened = lock(workspace);
    let before = opened.index.transact().snapshot();
    let result = f(&opened.store, &opened.index)?;
    save_index(&opened, &before)?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_title_is_the_first_heading_else_the_first_text() {
        let doc = |content: Value| json!({ "type": "doc", "content": content });
        let p =
            |t: &str| json!({ "type": "paragraph", "content": [{ "type": "text", "text": t }] });
        let h = |t: &str| json!({ "type": "heading", "attrs": { "level": 2 }, "content": [{ "type": "text", "text": t }] });
        assert_eq!(
            auto_title(&doc(json!([p("  intro "), h("Title")]))).as_deref(),
            Some("Title")
        );
        assert_eq!(
            auto_title(&doc(json!([p(""), p("First")]))).as_deref(),
            Some("First")
        );
        let list = json!({ "type": "bulletList", "content": [{ "type": "listItem", "content": [p("Item")] }] });
        assert_eq!(auto_title(&doc(json!([list]))).as_deref(), Some("Item"));
        assert_eq!(auto_title(&doc(json!([]))), None);
    }

    /// The index's entries as `PageInfo`s, in the tree's order.
    fn listed(index: &Doc) -> Vec<PageInfo> {
        let mut list: Vec<PageInfo> = tree::entries(index, &no_files()).values().map(info).collect();
        list.sort_by(|a, b| a.order.total_cmp(&b.order));
        list
    }

    /// No page is an open file here.
    fn no_files() -> HashMap<String, String> {
        HashMap::new()
    }

    fn titles_under(index: &Doc, parent: Option<&str>) -> Vec<String> {
        listed(index)
            .into_iter()
            .filter(|p| p.parent_id.as_deref() == parent)
            .map(|p| p.title)
            .collect()
    }

    #[test]
    fn a_new_page_should_go_last_among_its_siblings_with_an_auto_title() {
        let index = ydoc::new_doc();
        tree::create(&index, &no_files(), "a", "A", None, "page", 10).unwrap();
        tree::create(&index, &no_files(), "f", "Folder", None, "folder", 11).unwrap();
        tree::create(&index, &no_files(), "b", "B", Some("f"), "page", 12).unwrap();
        assert_eq!(titles_under(&index, None), ["A", "Folder"]);
        assert_eq!(titles_under(&index, Some("f")), ["B"]);
        let pages = listed(&index);
        let by_id = |id: &str| pages.iter().find(|p| p.id == id).unwrap();
        assert_eq!(by_id("a").title_source, "auto");
        assert_eq!(by_id("a").created_at, 10.0);
        assert_eq!(by_id("f").title_source, "manual", "a folder's name is the user's");
    }

    #[test]
    fn a_page_should_not_be_made_of_an_unknown_kind_or_under_an_unknown_parent() {
        let index = ydoc::new_doc();
        assert!(tree::create(&index, &no_files(), "a", "A", None, "note", 1).is_err());
        assert!(tree::create(&index, &no_files(), "a", "A", Some("nope"), "page", 1).is_err());
        assert!(listed(&index).is_empty());
    }

    #[test]
    fn a_renamed_page_should_keep_its_title_and_note_the_time() {
        let index = ydoc::new_doc();
        tree::create(&index, &no_files(), "a", "A", None, "page", 1).unwrap();
        tree::rename(&index, "a", "Mine", 5).unwrap();
        let page = &listed(&index)[0];
        assert_eq!(
            (page.title.as_str(), page.title_source.as_str(), page.updated_at),
            ("Mine", "manual", 5.0)
        );
        assert!(tree::rename(&index, "gone", "X", 5).is_err());
    }

    #[test]
    fn a_move_should_land_before_the_named_sibling_or_last() {
        let index = ydoc::new_doc();
        for (id, title) in [("a", "A"), ("b", "B"), ("c", "C")] {
            tree::create(&index, &no_files(), id, title, None, "page", 1).unwrap();
        }
        assert!(tree::move_to(&index, &no_files(), "c", None, Some("a")));
        assert_eq!(titles_under(&index, None), ["C", "A", "B"]);
        assert!(tree::move_to(&index, &no_files(), "c", None, Some("b")));
        assert_eq!(titles_under(&index, None), ["A", "C", "B"]);
        assert!(tree::move_to(&index, &no_files(), "a", None, None));
        assert_eq!(titles_under(&index, None), ["C", "B", "A"]);
    }

    #[test]
    fn a_move_into_itself_or_its_own_child_should_be_refused() {
        let index = ydoc::new_doc();
        tree::create(&index, &no_files(), "f", "F", None, "folder", 1).unwrap();
        tree::create(&index, &no_files(), "g", "G", Some("f"), "folder", 1).unwrap();
        assert!(!tree::move_to(&index, &no_files(), "f", Some("f"), None));
        assert!(!tree::move_to(&index, &no_files(), "f", Some("g"), None));
        assert!(!tree::move_to(&index, &no_files(), "gone", None, None));
        assert!(tree::move_to(&index, &no_files(), "g", None, None));
        assert_eq!(titles_under(&index, None), ["F", "G"]);
    }

    #[test]
    fn a_page_linked_to_a_file_should_leave_the_tree_for_the_open_files() {
        let index = ydoc::new_doc();
        tree::create(&index, &no_files(), "a", "A", None, "page", 1).unwrap();
        tree::create(&index, &no_files(), "b", "B", None, "page", 1).unwrap();
        tree::create(&index, &no_files(), "c", "C", None, "page", 1).unwrap();
        let mut files = HashMap::new();
        files.insert("b".to_owned(), "/home/u/zeta.typ".to_owned());
        files.insert("c".to_owned(), "/home/u/alpha.typ".to_owned());
        let open: Vec<String> = tree::opened_files(&index, &files).into_iter().map(|p| p.id).collect();
        assert_eq!(open, ["c", "b"], "by file name");
        let tree: Vec<String> = tree::listed(&index, &files).into_iter().map(|p| p.id).collect();
        assert_eq!(tree, ["a"]);
        assert!(tree::move_to(&index, &files, "a", None, None));
        assert_eq!(titles_under(&index, None).len(), 3, "entries stay in the index");
        files.remove("b");
        assert_eq!(tree::opened_files(&index, &files).len(), 1);
    }

    #[test]
    fn a_linked_file_s_path_should_never_be_written_to_the_index() {
        let opened = empty_workspace();
        tree::create(&opened.index, &no_files(), "p", "P", None, "page", 1).unwrap();
        links::set_link(&opened.store, "p", &links::Link { path: "/home/u/x.typ".into(), disk: None, saved: String::new() })
            .unwrap();
        assert_eq!(tree::opened_files(&opened.index, &opened.files().unwrap())[0].file.as_deref(), Some("/home/u/x.typ"));
        let state = opened.index.transact().encode_state_as_update_v1(&StateVector::default());
        let text = String::from_utf8_lossy(&state);
        assert!(!text.contains("/home/u"), "the index holds no path");
    }

    #[test]
    fn a_star_should_be_set_and_cleared() {
        let index = ydoc::new_doc();
        tree::create(&index, &no_files(), "a", "A", None, "page", 1).unwrap();
        tree::set_starred(&index, "a", true).unwrap();
        assert!(listed(&index)[0].starred);
        tree::set_starred(&index, "a", false).unwrap();
        assert!(!listed(&index)[0].starred);
    }

    #[test]
    fn removing_a_folder_should_remove_what_is_inside_and_name_its_pages() {
        let index = ydoc::new_doc();
        tree::create(&index, &no_files(), "f", "F", None, "folder", 1).unwrap();
        tree::create(&index, &no_files(), "a", "A", Some("f"), "page", 1).unwrap();
        tree::create(&index, &no_files(), "g", "G", Some("f"), "folder", 1).unwrap();
        tree::create(&index, &no_files(), "b", "B", Some("g"), "page", 1).unwrap();
        tree::create(&index, &no_files(), "kept", "Kept", None, "page", 1).unwrap();
        let mut gone = tree::remove(&index, &no_files(), "f").unwrap();
        gone.sort();
        assert_eq!(gone, ["a", "b"]);
        assert_eq!(titles_under(&index, None), ["Kept"]);
    }

    #[test]
    fn a_deleted_page_s_document_should_be_gone_from_the_store() {
        let store = Store::in_memory();
        store.append(&crate::names::page("w", "a"), b"x").unwrap();
        store.append(&crate::names::page("w", "b"), b"y").unwrap();
        store.remove(&crate::names::page("w", "a")).unwrap();
        assert_eq!(store.names().unwrap(), [crate::names::page("w", "b")]);
    }

    #[test]
    fn a_change_to_the_index_should_reach_its_listeners_and_none_else() {
        let opened = empty_workspace();
        let index = &opened.index;
        let (sender, mut receiver) = tokio::sync::mpsc::unbounded_channel();
        lock(listeners()).push(sender);
        let before = index.transact().snapshot();
        assert!(!save_index(&opened, &before).unwrap());
        assert!(receiver.try_recv().is_err(), "no change, no call");
        tree::create(index, &no_files(), "a", "A", None, "page", 1).unwrap();
        assert!(save_index(&opened, &before).unwrap());
        assert!(receiver.try_recv().is_ok());
    }

    #[test]
    fn a_new_id_should_look_like_a_random_uuid() {
        let id = new_id().unwrap();
        assert_eq!(id.len(), 36);
        assert_eq!(&id[14..15], "4");
        assert_ne!(id, new_id().unwrap());
    }

    #[test]
    fn a_difference_is_named_by_its_path() {
        let a = json!({ "content": [{ "attrs": { "level": 1 } }] });
        let b = json!({ "content": [{ "attrs": { "level": 2 } }] });
        assert_eq!(
            first_difference(&a, &b, "").as_deref(),
            Some("content.0.attrs.level")
        );
        assert_eq!(first_difference(&a, &a, ""), None);
    }

    #[test]
    fn a_project_file_should_be_written_until_it_changes_outside_then_only_when_forced() {
        let dir = std::env::temp_dir().join(format!("mycel-nsh-project-save-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let main = dir.join("main.typ");
        std::fs::write(&main, "= Main").unwrap();
        let path = main.to_str().unwrap().to_owned();
        let opened = empty_workspace();
        let id = link_file(&opened, &path, "main", &filling("= Main"), disk("= Main"), 1).unwrap().page_id;
        let workspace: Handle = Arc::new(Mutex::new(opened));
        let save = |rel: &str, data: &[u8], force: bool| crate::project::save_file_in(&workspace, &path, rel, data, force).unwrap();
        assert_eq!(save("chapters/one.typ", b"One", false), "saved", "a new file");
        std::fs::write(dir.join("refs.bib"), "never read").unwrap();
        assert_eq!(save("refs.bib", b"mine", false), "changed", "a file Mycel never read");
        std::fs::write(dir.join("chapters/one.typ"), "edited elsewhere").unwrap();
        assert_eq!(save("chapters/one.typ", b"Two", false), "changed");
        assert_eq!(std::fs::read(dir.join("chapters/one.typ")).unwrap(), b"edited elsewhere");
        assert_eq!(save("chapters/one.typ", b"Two", true), "saved");
        assert_eq!(std::fs::read(dir.join("chapters/one.typ")).unwrap(), b"Two");
        let known = with_linked(&workspace, &path, links::link_files).unwrap();
        assert_eq!(known, [("chapters/one.typ".to_owned(), b"Two".to_vec())]);
        assert!(with_linked(&workspace, "/elsewhere.typ", links::link_files).is_err(), "{id} only");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Links `main.typ` in a fresh folder beside a `refs.bib` on disk; with
    /// `relink`, links it a second time first, as a page linked before
    /// Mycel kept its files (it keeps its content, so isn't filled). Returns
    /// what saving other bytes to `refs.bib` answers.
    fn save_over_refs_after_linking(name: &str, relink: bool) -> String {
        let dir = std::env::temp_dir().join(format!("mycel-nsh-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("main.typ"), "= Main").unwrap();
        std::fs::write(dir.join("refs.bib"), "theirs").unwrap();
        let path = dir.join("main.typ").to_str().unwrap().to_owned();
        let files = [("refs.bib".to_owned(), b"theirs".to_vec())];
        let opened = empty_workspace();
        let mut linked = link_file(&opened, &path, "main", &filling("= Main"), disk("= Main"), 1).unwrap();
        if relink {
            linked = link_file(&opened, &path, "main", &filling("= Main"), disk("= Main"), 2).unwrap();
        }
        note_taken_files(&opened.store, &linked, &path, &files).unwrap();
        let workspace: Handle = Arc::new(Mutex::new(opened));
        let answer = crate::project::save_file_in(&workspace, &path, "refs.bib", b"mine", false).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        answer
    }

    #[test]
    fn a_page_filled_from_a_file_should_know_the_files_it_took() {
        assert_eq!(save_over_refs_after_linking("filled", false), "saved");
    }

    #[test]
    fn a_page_that_kept_its_content_should_not_take_the_files_on_disk_as_known() {
        assert_eq!(save_over_refs_after_linking("kept", true), "changed");
    }

    #[test]
    fn a_copy_into_the_workspace_should_be_an_unlinked_page_of_the_tree_with_the_files() {
        let opened = empty_workspace();
        let linked = link_file(&opened, "/a.typ", "notes", &filling("= Hi"), disk("= Hi"), 1).unwrap().page_id;
        let workspace: Handle = Arc::new(Mutex::new(opened));
        let copy = copy_linked(&workspace, "/a.typ").unwrap();
        let opened = lock(&workspace);
        assert_ne!(copy, linked);
        assert_eq!(page_source(&opened, &copy), "= Hi\n");
        let doc = opened.store.load(&opened.page_name(&copy)).unwrap();
        let mut files: Vec<String> = page_files(&opened.store, &doc).into_iter().map(|(path, _)| path).collect();
        files.sort();
        assert_eq!(files, ["ch1.typ", "pic.png"]);
        assert_eq!(links::link(&opened.store, &copy).unwrap(), None, "linked to nothing");
        let listed: Vec<PageInfo> = tree::opened_files(&opened.index, &opened.files().unwrap());
        assert_eq!(listed.len(), 1, "the copy isn't an open file");
        assert!(tree::exists(&opened.index, &copy));
    }

    #[test]
    fn an_imported_page_should_hold_its_source_and_files() {
        let opened = empty_workspace();
        let fill = filling("= Imported");
        let id = import_page(&opened, "Imported", &fill, 1).unwrap();
        assert_eq!(page_source(&opened, &id), "= Imported\n");
        assert!(tree::exists(&opened.index, &id));
    }

    #[test]
    fn an_imported_template_starter_should_take_the_template_s_title_at_once() {
        let opened = empty_workspace();
        let fill = filling("#import \"@preview/paper:0.1.0\": paper\n#show: paper.with(title: [Thesis title])\n\n= Introduction");
        let id = import_page(&opened, "paper", &fill, 1).unwrap();
        assert_eq!(info(&tree_entry(&opened.index, &id)).title, "Thesis title");
        let plain = import_page(&opened, "notes", &filling("= Introduction"), 2).unwrap();
        assert_eq!(info(&tree_entry(&opened.index, &plain)).title, "notes");
    }

    fn empty_workspace() -> Opened {
        Opened::new(Store::in_memory(), crate::workspaces::WorkspaceEntry::first(1.0)).unwrap()
    }

    fn filling(source: &str) -> Filling {
        Filling::of(&crate::files::Contents {
            title: "notes".into(),
            source: source.into(),
            files: vec![
                ("ch1.typ".into(), b"= Chapter".to_vec()),
                ("pic.png".into(), vec![0x89, b'P', b'N', b'G']),
            ],
        })
    }

    fn page_source(opened: &Opened, id: &str) -> String {
        let doc = opened.store.load(&opened.page_name(id)).unwrap();
        typst_of(&page_node(&doc).unwrap()).unwrap()
    }

    fn disk(text: &str) -> Option<Vec<u8>> {
        Some(text.as_bytes().to_vec())
    }

    #[test]
    fn a_linked_file_should_become_one_open_file_page_with_its_files() {
        let opened = empty_workspace();
        let first = link_file(&opened, "/a.typ", "notes", &filling("= Hi"), disk("= Hi"), 1).unwrap();
        let again = link_file(&opened, "/a.typ", "notes", &filling("= Hi"), disk("= Hi"), 2).unwrap();
        assert_eq!(first.page_id, again.page_id);
        let files = tree::opened_files(&opened.index, &opened.files().unwrap());
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].file.as_deref(), Some("/a.typ"));
        assert!(page_source(&opened, &first.page_id).contains("= Hi"));
        let doc = opened.store.load(&opened.page_name(&first.page_id)).unwrap();
        let paths: Vec<String> = page_files(&opened.store, &doc).into_iter().map(|(p, _)| p).collect();
        assert_eq!(paths, ["pic.png", "ch1.typ"], "an asset, then a source");
        let link = links::link(&opened.store, &first.page_id).unwrap().unwrap();
        assert_eq!(link.saved, page_source(&opened, &first.page_id));
    }

    #[test]
    fn a_file_changed_while_its_page_had_no_edits_should_refill_the_page() {
        let opened = empty_workspace();
        let id = link_file(&opened, "/a.typ", "notes", &filling("= Hi"), disk("= Hi"), 1).unwrap().page_id;
        let linked = link_file(&opened, "/a.typ", "notes", &filling("= Bye"), disk("= Bye"), 2).unwrap();
        assert_eq!((linked.page_id.as_str(), linked.keep_known), (id.as_str(), None));
        assert!(page_source(&opened, &id).contains("= Bye"));
        assert_eq!(links::link(&opened.store, &id).unwrap().unwrap().disk, disk("= Bye"));
    }

    #[test]
    fn a_file_changed_while_its_page_had_edits_should_keep_both() {
        let opened = empty_workspace();
        let id = link_file(&opened, "/a.typ", "notes", &filling("= Hi"), disk("= Hi"), 1).unwrap().page_id;
        // An edit the file never got.
        let doc = opened.store.load(&opened.page_name(&id)).unwrap();
        let before = doc.transact().snapshot();
        filling("= Mine").write(&opened.store, &doc).unwrap();
        save(&opened.store, &opened.page_name(&id), &doc, &before).unwrap();
        let linked = link_file(&opened, "/a.typ", "notes", &filling("= Theirs"), disk("= Theirs"), 2).unwrap();
        assert_eq!(linked.keep_known, Some(disk("= Hi")));
        assert!(page_source(&opened, &id).contains("= Mine"));
    }

    #[test]
    fn loading_theirs_should_replace_the_page_s_edits_and_link_the_file_as_it_is() {
        let opened = empty_workspace();
        let id = link_file(&opened, "/b.typ", "notes", &filling("= Hi"), disk("= Hi"), 1).unwrap().page_id;
        let doc = opened.store.load(&opened.page_name(&id)).unwrap();
        let before = doc.transact().snapshot();
        filling("= Mine").write(&opened.store, &doc).unwrap();
        save(&opened.store, &opened.page_name(&id), &doc, &before).unwrap();
        refill(&opened, &id, "/b.typ", &filling("= Theirs"), disk("= Theirs")).unwrap();
        let link = links::link(&opened.store, &id).unwrap().unwrap();
        assert!(page_source(&opened, &id).contains("= Theirs"));
        assert_eq!((link.disk, link.saved), (disk("= Theirs"), page_source(&opened, &id)));
    }

    #[test]
    fn a_link_to_a_deleted_page_should_be_replaced_by_a_new_page() {
        let opened = empty_workspace();
        let id = link_file(&opened, "/a.typ", "notes", &filling("= Hi"), disk("= Hi"), 1).unwrap().page_id;
        tree::remove(&opened.index, &no_files(), &id).unwrap();
        let again = link_file(&opened, "/a.typ", "notes", &filling("= Hi"), disk("= Hi"), 2).unwrap();
        assert_ne!(again.page_id, id);
        assert_eq!(linked_page(&opened, "/a.typ").unwrap(), Some(again.page_id));
    }

    #[test]
    fn a_page_keeps_text_files_under_a_mebibyte_as_sources() {
        assert_eq!(source_text("refs.bib", b"@a{}").as_deref(), Some("@a{}"));
        assert_eq!(source_text("pic.png", b"x"), None);
        assert_eq!(source_text(".typ", b"x"), None);
        assert_eq!(source_text("big.txt", &vec![b'a'; MAX_SOURCE_BYTES + 1]), None);
        assert_eq!(source_text("bad.txt", &[0xff, 0xfe]), None);
    }

    #[test]
    fn following_content_should_take_the_first_heading_and_auto_titles() {
        let opened = empty_workspace();
        tree::create(&opened.index, &no_files(), "p", "Mine", None, "page", 1).unwrap();
        tree::rename(&opened.index, "p", "Mine", 2).unwrap();
        let doc = ydoc::new_doc();
        filling("= Heading\n\nText").write(&opened.store, &doc).unwrap();
        let title = content_title(&doc).unwrap();
        tree::follow_content(&opened.index, "p", &title, 3).unwrap();
        let page = info(&tree_entry(&opened.index, "p"));
        assert_eq!((page.title.as_str(), page.title_source.as_str()), ("Heading", "auto"));
    }

    fn tree_entry(index: &Doc, id: &str) -> JsonMap<String, Value> {
        page_meta(index, id).unwrap()
    }

    #[test]
    fn a_change_that_only_deletes_should_be_saved() {
        let store = Store::in_memory();
        let doc = ydoc::new_doc();
        let map = doc.get_or_insert_map("m");
        let before = doc.transact().snapshot();
        map.insert(&mut doc.transact_mut(), "k", "v");
        assert!(save(&store, "d", &doc, &before).unwrap());
        let before = doc.transact().snapshot();
        map.remove(&mut doc.transact_mut(), "k");
        assert!(save(&store, "d", &doc, &before).unwrap(), "a deletion is a change");
        let loaded = store.load("d").unwrap();
        let txn = loaded.transact();
        assert!(txn.get_map("m").unwrap().get(&txn, "k").is_none());
    }

    /// A workspace with page `p` stored, its document reloaded each call.
    /// Stores page `id` with a paragraph linking to each of `targets`.
    fn store_page_linking(opened: &Opened, id: &str, title: &str, targets: &[&str]) {
        tree::create(&opened.index, &no_files(), id, title, None, "page", 1).unwrap();
        let content: Vec<Value> = targets
            .iter()
            .map(|t| {
                json!({ "type": "paragraph", "content": [{ "type": "text", "text": "see",
                    "marks": [{ "type": "link", "attrs": { "href": format!("mycel://page/{t}#top") } }] }] })
            })
            .collect();
        let doc = ydoc::new_doc();
        let before = doc.transact().snapshot();
        let fragment = doc.get_or_insert_xml_fragment("default");
        ydoc::update_fragment(&mut doc.transact_mut(), &fragment, &json!({ "type": "doc", "content": content }));
        save(&opened.store, &opened.page_name(id), &doc, &before).unwrap();
    }

    fn ids(pages: &[PageInfo]) -> Vec<&str> {
        pages.iter().map(|p| p.id.as_str()).collect()
    }

    #[test]
    fn pages_linking_to_a_page_should_be_found_by_title_even_unopened() {
        let opened = empty_workspace();
        store_page_linking(&opened, "a", "A", &[]);
        store_page_linking(&opened, "c", "Zeta", &["a", "b"]);
        store_page_linking(&opened, "b", "Beta", &["a", "a"]);
        let from = linked_pages(&opened, "a", false).unwrap();
        assert_eq!(ids(&from), ["b", "c"]);
    }

    #[test]
    fn a_page_s_links_should_be_the_existing_pages_it_names_once() {
        let opened = empty_workspace();
        store_page_linking(&opened, "a", "A", &[]);
        store_page_linking(&opened, "c", "C", &["a", "gone", "a"]);
        let to = linked_pages(&opened, "c", true).unwrap();
        assert_eq!(ids(&to), ["a"]);
    }

    #[test]
    fn an_edit_that_drops_a_link_should_drop_the_backlink() {
        let opened = empty_workspace();
        store_page_linking(&opened, "a", "A", &[]);
        store_page_linking(&opened, "b", "B", &["a"]);
        assert_eq!(linked_pages(&opened, "a", false).unwrap().len(), 1);
        record_links(&opened, "b", &page_links_in(&json!({ "type": "doc" }))).unwrap();
        assert!(linked_pages(&opened, "a", false).unwrap().is_empty());
    }

    fn with_page_p() -> Opened {
        let opened = empty_workspace();
        tree::create(&opened.index, &no_files(), "p", "P", None, "page", 1).unwrap();
        opened
    }

    fn listed_files(opened: &Opened) -> Vec<(String, String, f64)> {
        with_page(opened, "p", |doc| page_file_list(&opened.store, doc))
            .unwrap()
            .into_iter()
            .map(|f| (f.path, f.kind, f.size))
            .collect()
    }

    #[test]
    fn page_files_should_be_written_listed_and_read_back_by_kind() {
        let opened = with_page_p();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "refs.bib", b"@a{}")).unwrap();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "pic.png", &[1, 2, 3])).unwrap();
        assert_eq!(
            listed_files(&opened),
            [("pic.png".into(), "asset".into(), 3.0), ("refs.bib".into(), "source".into(), 4.0)]
        );
        let read = |path: &str| with_page(&opened, "p", |doc| read_page_file(&opened.store, doc, path)).unwrap();
        assert_eq!(read("pic.png"), Some(vec![1, 2, 3]));
        assert_eq!(read("refs.bib"), Some(b"@a{}".to_vec()));
        assert_eq!(read("gone.png"), None);
    }

    fn read_text(opened: &Opened, path: &str) -> String {
        let bytes = with_page(opened, "p", |doc| read_page_file(&opened.store, doc, path)).unwrap().unwrap();
        String::from_utf8(bytes).unwrap()
    }

    #[test]
    fn a_text_file_edit_should_insert_in_place_and_return_the_new_text() {
        let opened = with_page_p();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "a.bib", b"@a{}")).unwrap();
        let text = change_page(&opened, "p", |doc| edit_page_file(doc, "a.bib", 1, 1, "x")).unwrap();
        assert_eq!((text.as_str(), read_text(&opened, "a.bib").as_str()), ("@xa{}", "@xa{}"));
    }

    #[test]
    fn a_text_file_edit_should_replace_a_stretch_with_one_delete_and_one_insert() {
        let opened = with_page_p();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "a.txt", b"one two three")).unwrap();
        change_page(&opened, "p", |doc| edit_page_file(doc, "a.txt", 4, 7, "2")).unwrap();
        change_page(&opened, "p", |doc| edit_page_file(doc, "a.txt", 0, 4, "")).unwrap();
        assert_eq!(read_text(&opened, "a.txt"), "2 three");
    }

    #[test]
    fn a_text_file_edit_should_count_offsets_in_utf16_units_after_an_emoji() {
        let opened = with_page_p();
        // 😀 is two UTF-16 units and four UTF-8 bytes: "b" is at 3.
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "a.txt", "a😀b".as_bytes())).unwrap();
        change_page(&opened, "p", |doc| edit_page_file(doc, "a.txt", 3, 4, "c")).unwrap();
        assert_eq!(read_text(&opened, "a.txt"), "a😀c");
    }

    #[test]
    fn a_text_file_edit_should_refuse_offsets_past_the_end_counted_in_utf16() {
        let opened = with_page_p();
        // Five UTF-8 bytes, three UTF-16 units: 4 is past the end.
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "a.txt", "😀a".as_bytes())).unwrap();
        assert!(change_page(&opened, "p", |doc| edit_page_file(doc, "a.txt", 4, 4, "x")).is_err());
        assert!(change_page(&opened, "p", |doc| edit_page_file(doc, "a.txt", 3, 3, "x")).is_ok());
        assert_eq!(read_text(&opened, "a.txt"), "😀ax");
    }

    #[test]
    fn a_text_file_edit_should_refuse_a_reversed_range_or_one_inside_a_character() {
        let opened = with_page_p();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "a.txt", "a😀b".as_bytes())).unwrap();
        assert!(change_page(&opened, "p", |doc| edit_page_file(doc, "a.txt", 2, 1, "")).is_err());
        assert!(change_page(&opened, "p", |doc| edit_page_file(doc, "a.txt", 2, 3, "")).is_err());
        assert_eq!(read_text(&opened, "a.txt"), "a😀b");
    }

    #[test]
    fn a_text_file_edit_should_be_refused_on_an_asset_or_a_missing_file() {
        let opened = with_page_p();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "pic.png", &[1, 2, 3])).unwrap();
        assert!(change_page(&opened, "p", |doc| edit_page_file(doc, "pic.png", 0, 0, "x")).is_err());
        assert!(change_page(&opened, "p", |doc| edit_page_file(doc, "gone.txt", 0, 0, "x")).is_err());
    }

    #[test]
    fn a_text_file_edit_should_merge_with_a_concurrent_edit_of_the_same_text() {
        let opened = with_page_p();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "a.txt", b"ac")).unwrap();
        // Another replica's edit at the start, made from the same state.
        let doc = opened.store.load(&opened.page_name("p")).unwrap();
        let other = ydoc::new_doc();
        other
            .transact_mut()
            .apply_update(Update::decode_v1(&doc.transact().encode_state_as_update_v1(&StateVector::default())).unwrap())
            .unwrap();
        change_page(&opened, "p", |doc| edit_page_file(doc, "a.txt", 1, 1, "b")).unwrap();
        {
            use yrs::Text as _;
            let sources = other.get_or_insert_map("sources");
            let mut txn = other.transact_mut();
            let Some(Out::YText(text)) = sources.get(&txn, "a.txt") else { panic!("a.txt is a text") };
            text.insert(&mut txn, 0, ">");
        }
        let theirs = other.transact().encode_state_as_update_v1(&StateVector::default());
        let doc = opened.store.load(&opened.page_name("p")).unwrap();
        doc.transact_mut().apply_update(Update::decode_v1(&theirs).unwrap()).unwrap();
        let txn = doc.transact();
        let Some(Out::YText(text)) = txn.get_map("sources").and_then(|s| s.get(&txn, "a.txt")) else {
            panic!("a.txt is a text")
        };
        assert_eq!(text.get_string(&txn), ">abc");
    }

    #[test]
    fn a_page_file_should_rename_unless_the_name_is_taken_and_then_go() {
        let opened = with_page_p();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "a.png", &[1])).unwrap();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "b.txt", b"b")).unwrap();
        assert!(!change_page(&opened, "p", |doc| rename_page_file(doc, "a.png", "b.txt")).unwrap());
        assert!(change_page(&opened, "p", |doc| rename_page_file(doc, "b.txt", "c/d.txt")).unwrap());
        change_page(&opened, "p", |doc| {
            remove_page_file(doc, "a.png");
            Ok(())
        })
        .unwrap();
        assert_eq!(listed_files(&opened), [("c/d.txt".into(), "source".into(), 1.0)]);
    }

    #[test]
    fn a_page_file_path_should_stay_inside_the_page() {
        assert_eq!(page_file_path("/img/./a.png").unwrap(), "img/a.png");
        assert!(page_file_path("../etc/passwd").is_err());
        assert!(page_file_path("a/../../b").is_err());
        assert!(page_file_path("/").is_err());
    }

    #[test]
    fn collecting_should_delete_only_assets_nothing_names() {
        let opened = with_page_p();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "pic.png", &[7])).unwrap();
        let used = opened.store.put_asset(&[7]).unwrap();
        let unused = opened.store.put_asset(&[8]).unwrap();
        // A library font, as main's index keeps it.
        let font = opened.store.put_asset(&[9]).unwrap();
        let fonts = opened.index.get_or_insert_map("fonts");
        let before = opened.index.transact().snapshot();
        fonts.insert(
            &mut opened.index.transact_mut(),
            font.as_str(),
            ydoc::json_to_any(&json!({ "key": font, "fileName": "a.ttf", "addedAt": 1 })),
        );
        save_index(&opened, &before).unwrap();
        assert_eq!(collect_assets(&opened.store, |_| Default::default()).unwrap(), 1);
        let left = opened.store.asset_keys().unwrap();
        assert!(left.contains(&used) && left.contains(&font) && !left.contains(&unused));
    }

    #[test]
    fn an_asset_being_added_should_stay_until_it_is_named_or_its_time_is_up() {
        let opened = with_page_p();
        let adding = opened.store.put_asset(&[21]).unwrap();
        let stale = opened.store.put_asset(&[22]).unwrap();
        let placed = opened.store.put_asset(&[23]).unwrap();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "x.png", &[23])).unwrap();
        {
            let mut storing = lock(storing());
            let now = std::time::Instant::now();
            storing.insert(adding.clone(), now);
            storing.insert(placed.clone(), now);
            storing.insert(stale.clone(), now.checked_sub(STORING_FOR).unwrap());
        }
        assert_eq!(collect_assets(&opened.store, being_added).unwrap(), 1);
        let left = opened.store.asset_keys().unwrap();
        assert!(left.contains(&adding) && left.contains(&placed) && !left.contains(&stale));
        // Named by a page now: no longer being added.
        assert!(!lock(storing()).contains_key(&placed));
    }

    #[test]
    fn a_page_made_from_a_file_should_open_editable() {
        let store = Store::in_memory();
        for (name, source) in crate::SAMPLES {
            let doc = ydoc::new_doc();
            Filling::of(&crate::files::Contents {
                title: (*name).into(),
                source: (*source).into(),
                files: Vec::new(),
            })
            .write(&store, &doc)
            .unwrap();
            let (blocks, _, _) = open_doc(&store, &doc).unwrap();
            let back = blocks_from_editor(&blocks).unwrap();
            assert_eq!(would_change(&doc, &back), None, "{name} opens read-only");
        }
    }

    /// A page document holding `blocks` as stored.
    fn stored(blocks: Value) -> Doc {
        let doc = ydoc::new_doc();
        let fragment = doc.get_or_insert_xml_fragment("default");
        ydoc::update_fragment(&mut doc.transact_mut(), &fragment, &json!({ "type": "doc", "content": blocks }));
        doc
    }

    /// Where writing `blocks`, as the editor gives them, into `doc` would change it.
    fn editor_change(doc: &Doc, blocks: Value) -> Option<String> {
        let editor = json!({ "type": "doc", "content": blocks }).to_string();
        would_change(doc, &blocks_from_editor(&editor).unwrap())
    }

    /// A one-cell table: its header cell with `attrs`, as the editor or the store has it.
    fn header_table(attrs: Value) -> Value {
        json!([{ "type": "table", "attrs": { "columns": 1 }, "content": [{ "type": "tableRow", "attrs": { "height": null }, "content": [
            { "type": "tableHeader", "attrs": attrs, "content": [
                { "type": "paragraph", "attrs": { "id": null, "tight": null, "label": null },
                  "content": [{ "type": "text", "text": "Name" }] }] }] }] }])
    }

    /// A header cell as the editor gives it: its spans and width at their defaults.
    fn editor_cell(colspan: i64) -> Value {
        json!({ "colspan": colspan, "rowspan": 1, "colwidth": null, "align": null })
    }

    #[test]
    fn a_cell_stored_without_spans_should_open_editable_with_the_editor_s_spans_of_one() {
        let doc = stored(header_table(json!({})));
        assert_eq!(editor_change(&doc, header_table(editor_cell(1))), None);
    }

    #[test]
    fn a_cell_stored_with_spans_of_one_should_open_editable() {
        let doc = stored(header_table(json!({ "colspan": 1, "rowspan": 1 })));
        assert_eq!(editor_change(&doc, header_table(editor_cell(1))), None);
    }

    #[test]
    fn a_cell_whose_span_the_editor_lost_should_be_a_change() {
        let doc = stored(header_table(json!({ "colspan": 2 })));
        assert!(editor_change(&doc, header_table(editor_cell(1))).is_some());
    }

    /// A paragraph linking to example.com, the link's attributes `attrs`.
    fn linked(attrs: Value) -> Value {
        json!([{ "type": "paragraph", "content": [
            { "type": "text", "text": "site", "marks": [{ "type": "link", "attrs": attrs }] }] }])
    }

    /// A link's attributes as Tiptap's editors (the web and Tauri apps) store them.
    fn tiptap_link() -> JsonMap<String, Value> {
        let attrs = json!({ "href": "https://example.com", "target": "_blank", "rel": "noopener noreferrer nofollow" });
        attrs.as_object().cloned().unwrap_or_default()
    }

    #[test]
    fn a_tiptap_link_should_open_editable_when_the_editor_keeps_its_target_and_rel() {
        let doc = stored(linked(Value::Object(tiptap_link())));
        // As `schema.ts` declares them on the link: unset ones `null`.
        let mut editor = tiptap_link();
        editor.insert("class".into(), Value::Null);
        editor.insert("title".into(), Value::Null);
        assert_eq!(editor_change(&doc, linked(Value::Object(editor))), None);
    }

    #[test]
    fn a_tiptap_link_should_be_a_change_when_the_editor_drops_its_target_and_rel() {
        let doc = stored(linked(Value::Object(tiptap_link())));
        let editor = json!({ "href": "https://example.com", "title": null });
        assert!(editor_change(&doc, linked(editor)).is_some());
    }

    const IEEE: &str = "@preview/charged-ieee:0.1.4";

    fn ieee() -> Value {
        json!({ "package": IEEE, "items": ["ieee"], "name": "ieee", "args": [] })
    }

    /// Page `p` stored with one paragraph and opened, edits written (`writable`).
    fn opened_page_p(writable: bool) -> Opened {
        let mut opened = with_page_p();
        let doc = ydoc::new_doc();
        let before = doc.transact().snapshot();
        let fragment = doc.get_or_insert_xml_fragment("default");
        ydoc::update_fragment(&mut doc.transact_mut(), &fragment, &blocks_from_editor(BLOCKS).unwrap());
        save(&opened.store, &opened.page_name("p"), &doc, &before).unwrap();
        let doc = opened.store.load(&opened.page_name("p")).unwrap();
        opened.pages.insert("p".into(), (doc, writable));
        opened
    }

    /// Page `p` read again from the store, as a reopen gives it to the editor.
    fn reopened_attrs(opened: &Opened) -> Value {
        let doc = opened.store.load(&opened.page_name("p")).unwrap();
        let (blocks, _, _) = open_doc(&opened.store, &doc).unwrap();
        serde_json::from_str::<Value>(&blocks).unwrap()["attrs"].clone()
    }

    const BLOCKS: &str = r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Body"}]}]}"#;

    #[test]
    fn page_attrs_should_reach_the_typst_of_the_next_edit() {
        let opened = opened_page_p(true);
        assert!(set_page_attrs(&opened, "p", &json!({ "template": ieee() })).unwrap());
        let typst = edit_page(&opened, "p", BLOCKS).unwrap();
        assert!(typst.starts_with(&format!("#import \"{IEEE}\"")), "{typst}");
        assert!(typst.contains("Body"), "{typst}");
    }

    #[test]
    fn page_attrs_should_be_kept_across_a_reopen_and_removed_by_null() {
        let opened = opened_page_p(true);
        let args = json!([{ "name": "title", "value": "\"Notes\"" }, { "name": "columns", "value": "2" }]);
        set_page_attrs(&opened, "p", &json!({ "template": ieee(), "defaultTemplateArgs": args, "other": 1 })).unwrap();
        let attrs = reopened_attrs(&opened);
        assert_eq!((&attrs["template"], &attrs["defaultTemplateArgs"]), (&ieee(), &args));
        assert!(attrs.get("other").is_none(), "only the editor's keys: {attrs}");
        set_page_attrs(&opened, "p", &json!({ "template": null })).unwrap();
        let attrs = reopened_attrs(&opened);
        assert!(attrs.get("template").is_none(), "{attrs}");
        assert_eq!(attrs["defaultTemplateArgs"], args, "a key not named stays");
    }

    #[test]
    fn unchanged_page_attrs_should_write_nothing() {
        let opened = opened_page_p(true);
        assert!(set_page_attrs(&opened, "p", &json!({ "template": ieee() })).unwrap());
        assert!(!set_page_attrs(&opened, "p", &json!({ "template": ieee() })).unwrap());
        assert!(!set_page_attrs(&opened, "p", &json!({ "defaultTemplateArgs": null })).unwrap());
        assert!(!set_page_attrs(&opened, "p", &json!({})).unwrap());
    }

    #[test]
    fn page_attrs_should_note_the_change_in_the_index_but_keep_the_title() {
        let opened = opened_page_p(true);
        set_page_attrs(&opened, "p", &json!({ "template": ieee() })).unwrap();
        let page = info(&tree_entry(&opened.index, "p"));
        assert!(page.updated_at > 1.0, "updatedAt follows: {}", page.updated_at);
        assert_eq!(page.title, "P");
    }

    #[test]
    fn page_attrs_should_be_refused_on_a_page_not_open_or_read_only() {
        let opened = opened_page_p(false);
        let attrs = json!({ "template": ieee() });
        assert!(set_page_attrs(&opened, "p", &attrs).unwrap_err().contains("read-only"));
        assert!(set_page_attrs(&opened, "q", &attrs).unwrap_err().contains("isn't open"));
        assert!(set_page_attrs(&opened, "p", &json!([1])).is_err());
        assert!(reopened_attrs(&opened).get("template").is_none());
    }

    const INTRO: &str = r#"{"type":"doc","content":[{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Intro"}]}]}"#;

    fn titled(value: &str) -> Value {
        json!({ "template": { "package": IEEE, "items": ["ieee"], "name": "ieee", "args": [{ "name": "title", "value": value }] } })
    }

    fn title_of(opened: &Opened) -> String {
        info(&tree_entry(&opened.index, "p")).title
    }

    #[test]
    fn unwrap_content_should_take_only_one_whole_content_block() {
        assert_eq!(unwrap_content(" [A *b* [c]] "), Some("A *b* [c]"));
        assert_eq!(unwrap_content(r"[a \] b]"), Some(r"a \] b"));
        assert_eq!(unwrap_content("[a] + [b]"), None);
        assert_eq!(unwrap_content("\"x\""), None);
        assert_eq!(unwrap_content("[open"), None);
        assert_eq!(unwrap_content("[ü]"), Some("ü"));
    }

    #[test]
    fn a_template_page_with_a_spanless_header_cell_should_open_editable_and_take_its_template_s_title_on_an_edit() {
        let mut opened = empty_workspace();
        // Named after its package when made, its title following content.
        tree::create(&opened.index, &no_files(), "p", "samk-templates", None, "page", 1).unwrap();
        let doc = ydoc::new_doc();
        let before = doc.transact().snapshot();
        let fragment = doc.get_or_insert_xml_fragment("default");
        let blocks = json!({ "type": "doc", "content": header_table(json!({})) });
        ydoc::update_fragment(&mut doc.transact_mut(), &fragment, &blocks);
        let attrs = doc.get_or_insert_map("attrs");
        attrs.insert(&mut doc.transact_mut(), "template", ydoc::json_to_any(&titled("[Thesis]")["template"]));
        save(&opened.store, &opened.page_name("p"), &doc, &before).unwrap();
        let doc = opened.store.load(&opened.page_name("p")).unwrap();
        // What `Pages::check` decides, with the editor's document.
        let writable = editor_change(&doc, header_table(editor_cell(1))).is_none();
        opened.pages.insert("p".into(), (doc, writable));
        let mut typed = header_table(editor_cell(1));
        typed[0]["content"][0]["content"][0]["content"][0]["content"][0]["text"] = json!("Names");
        edit_page(&opened, "p", &json!({ "type": "doc", "content": typed }).to_string()).unwrap();
        assert_eq!(title_of(&opened), "Thesis");
    }

    #[test]
    fn the_template_s_title_should_be_the_automatic_title_before_the_heading() {
        let opened = opened_page_p(true);
        // Set before any edit: the title changes with it.
        set_page_attrs(&opened, "p", &titled("[A *bold* title]")).unwrap();
        assert_eq!(title_of(&opened), "A bold title");
        edit_page(&opened, "p", INTRO).unwrap();
        assert_eq!(title_of(&opened), "A bold title");
        // A string isn't taken: the heading is.
        set_page_attrs(&opened, "p", &titled("\"x\"")).unwrap();
        assert_eq!(title_of(&opened), "Intro");
        set_page_attrs(&opened, "p", &titled(r"[ `Code`\_name ]")).unwrap();
        assert_eq!(title_of(&opened), "Codename");
        // Removing the template gives the heading back.
        set_page_attrs(&opened, "p", &json!({ "template": null })).unwrap();
        assert_eq!(title_of(&opened), "Intro");
    }

    #[test]
    fn the_document_s_title_should_name_the_page_when_the_template_gives_none() {
        let opened = opened_page_p(true);
        edit_page(&opened, "p", INTRO).unwrap();
        let with_document = |template_title: Option<&str>, document_title: &str| {
            let args: Vec<Value> = template_title
                .map(|value| json!({ "name": "title", "value": value }))
                .into_iter()
                .collect();
            json!({ "template": {
                "package": IEEE, "items": ["ieee"], "name": "ieee", "args": args,
                "document": { "args": [{ "name": "title", "value": document_title }], "at": 0 },
            } })
        };
        set_page_attrs(&opened, "p", &with_document(None, "[A *paper*]")).unwrap();
        assert_eq!(title_of(&opened), "A paper");
        // The document's title may be a string.
        set_page_attrs(&opened, "p", &with_document(None, "\"Notes\"")).unwrap();
        assert_eq!(title_of(&opened), "Notes");
        // The template's own title comes first.
        set_page_attrs(&opened, "p", &with_document(Some("[Paper]"), "\"Notes\"")).unwrap();
        assert_eq!(title_of(&opened), "Paper");
        // Neither: the heading.
        set_page_attrs(&opened, "p", &with_document(None, "title")).unwrap();
        assert_eq!(title_of(&opened), "Intro");
    }

    #[test]
    fn the_template_s_title_should_be_taken_on_following_content_but_not_over_a_manual_title() {
        let opened = opened_page_p(true);
        tree::rename(&opened.index, "p", "Mine", 2).unwrap();
        set_page_attrs(&opened, "p", &titled("[Paper]")).unwrap();
        edit_page(&opened, "p", INTRO).unwrap();
        assert_eq!(title_of(&opened), "Mine");
        let (doc, _) = &opened.pages["p"];
        tree::follow_content(&opened.index, "p", &content_title(doc).unwrap(), 3).unwrap();
        assert_eq!(title_of(&opened), "Paper");
    }

    // ---- Sync prerequisites ----

    /// A copy of `doc`, as another device that synced it has it.
    fn replica(doc: &Doc) -> Doc {
        let copy = ydoc::new_doc();
        let state = doc.transact().encode_state_as_update_v1(&StateVector::default());
        copy.transact_mut().apply_update(Update::decode_v1(&state).unwrap()).unwrap();
        copy
    }

    /// Gives `a` and `b` each other's changes, as two devices meeting.
    fn meet(a: &Doc, b: &Doc) {
        let to_b = a.transact().encode_state_as_update_v1(&b.transact().state_vector());
        let to_a = b.transact().encode_state_as_update_v1(&a.transact().state_vector());
        b.transact_mut().apply_update(Update::decode_v1(&to_b).unwrap()).unwrap();
        a.transact_mut().apply_update(Update::decode_v1(&to_a).unwrap()).unwrap();
    }

    fn index_with(pages: &[(&str, &str, Option<&str>)]) -> Doc {
        let index = ydoc::new_doc();
        for (id, kind, parent) in pages {
            tree::create(&index, &no_files(), id, &id.to_uppercase(), *parent, kind, 1).unwrap();
        }
        index
    }

    #[test]
    fn a_move_and_a_rename_and_a_star_on_two_devices_should_all_stay() {
        let here = index_with(&[("f", "folder", None), ("p", "page", None)]);
        let there = replica(&here);
        assert!(tree::move_to(&here, &no_files(), "p", Some("f"), None));
        tree::rename(&there, "p", "Renamed", 5).unwrap();
        tree::set_starred(&there, "p", true).unwrap();
        meet(&here, &there);
        for index in [&here, &there] {
            let page = info(&tree_entry(index, "p"));
            assert_eq!(page.parent_id.as_deref(), Some("f"), "the move stayed");
            assert_eq!((page.title.as_str(), page.starred), ("Renamed", true), "the rename and star stayed");
        }
    }

    #[test]
    fn an_edit_s_touch_and_a_move_on_two_devices_should_both_stay() {
        let here = empty_workspace();
        tree::create(&here.index, &no_files(), "f", "F", None, "folder", 1).unwrap();
        tree::create(&here.index, &no_files(), "p", "P", None, "page", 1).unwrap();
        let there = replica(&here.index);
        touch(&here, "p", Some("From content".into())).unwrap();
        assert!(tree::move_to(&there, &no_files(), "p", Some("f"), None));
        meet(&here.index, &there);
        let page = info(&tree_entry(&there, "p"));
        assert_eq!((page.title.as_str(), page.parent_id.as_deref()), ("From content", Some("f")));
    }

    #[test]
    fn moves_into_each_other_on_two_devices_should_read_as_a_tree_without_a_cycle() {
        let here = index_with(&[("a", "folder", None), ("b", "folder", None), ("c", "page", Some("b"))]);
        let there = replica(&here);
        assert!(tree::move_to(&here, &no_files(), "a", Some("b"), None));
        assert!(tree::move_to(&there, &no_files(), "b", Some("a"), None));
        meet(&here, &there);
        for index in [&here, &there] {
            let all = tree::entries(index, &no_files());
            let parent = |id: &str| all[id].get("parentId").and_then(Value::as_str).map(str::to_owned);
            // The cycle's smallest id goes to the top; the rest keeps its place.
            assert_eq!(parent("a"), None);
            assert_eq!(parent("b").as_deref(), Some("a"));
            assert_eq!(parent("c").as_deref(), Some("b"));
            assert_eq!(tree::listed(index, &no_files()).len(), 3, "every page is still listed");
        }
    }

    #[test]
    fn a_page_moved_into_a_folder_deleted_elsewhere_should_read_at_the_top() {
        let here = index_with(&[("f", "folder", None), ("p", "page", None)]);
        let there = replica(&here);
        assert!(tree::move_to(&here, &no_files(), "p", Some("f"), None));
        tree::remove(&there, &no_files(), "f").unwrap();
        meet(&here, &there);
        let page = info(&tree::entries(&here, &no_files())["p"]);
        assert_eq!(page.parent_id, None);
        assert_eq!(titles_under(&here, None), ["P"]);
    }

    #[test]
    fn an_entry_in_the_old_form_should_become_a_map_on_its_first_change_and_keep_unknown_fields() {
        let index = ydoc::new_doc();
        let pages = index.get_or_insert_map("pages");
        let old = json!({ "id": "p", "kind": "page", "title": "Old", "order": 1, "futureField": 7 });
        pages.insert(&mut index.transact_mut(), "p", ydoc::json_to_any(&old));
        assert_eq!(info(&tree_entry(&index, "p")).title, "Old", "read as it is");
        tree::set_starred(&index, "p", true).unwrap();
        let txn = index.transact();
        let Some(Out::YMap(entry)) = pages.get(&txn, "p") else {
            panic!("the entry isn't a map");
        };
        assert_eq!(entry.get(&txn, "futureField").map(|v| v.to_string(&txn)).as_deref(), Some("7"));
        assert_eq!(entry.get(&txn, "title").map(|v| v.to_string(&txn)).as_deref(), Some("Old"));
    }

    #[test]
    fn a_change_should_write_only_the_fields_it_changes() {
        let index = index_with(&[("p", "page", None)]);
        let before = index.transact().state_vector();
        tree::set_starred(&index, "p", false).unwrap();
        assert_eq!(index.transact().state_vector(), before, "already unstarred: nothing written");
        tree::set_starred(&index, "p", true).unwrap();
        let update = index.transact().encode_state_as_update_v1(&before);
        assert!(!String::from_utf8_lossy(&update).contains("titleSource"), "only `starred` was written");
    }

    /// A page whose blocks hold what the editor's schema lacks: a node type
    /// from a newer Mycel, and an attribute it doesn't know on a paragraph.
    fn page_from_the_future() -> Doc {
        stored(json!([
            { "type": "futureBlock", "attrs": { "mode": "x" }, "content": [{ "type": "text", "text": "kept" }] },
            { "type": "paragraph", "attrs": { "futureAttr": 3 }, "content": [{ "type": "text", "text": "Hi" }] },
        ]))
    }

    #[test]
    fn attributes_the_editor_lacks_should_survive_the_trip_through_rust() {
        let doc = stored(json!([
            { "type": "paragraph", "attrs": { "futureAttr": 3 }, "content": [{ "type": "text", "text": "Hi" }] },
        ]));
        let (blocks, _, _) = open_doc(&Store::in_memory(), &doc).unwrap();
        assert!(blocks.contains("futureAttr"), "{blocks}");
        assert_eq!(would_change(&doc, &blocks_from_editor(&blocks).unwrap()), None);
    }

    #[test]
    fn a_page_with_a_node_type_mycel_lacks_should_not_open_and_be_left_as_it_is() {
        // Typst can't be written for a node it doesn't know (`to_typst`), so
        // such a page isn't opened, let alone bound to the editor.
        let doc = page_from_the_future();
        let before = doc.transact().snapshot();
        assert!(open_doc(&Store::in_memory(), &doc).is_err());
        assert_eq!(doc.transact().snapshot(), before);
        // Blocks read and written back as they are change nothing.
        let fragment = doc.get_or_insert_xml_fragment("default");
        let blocks = ydoc::fragment_to_json(&fragment, &doc.transact());
        assert_eq!(would_change(&doc, &blocks), None);
    }

    #[test]
    fn a_page_whose_unknown_node_the_editor_dropped_should_not_be_bound() {
        let doc = page_from_the_future();
        let dropped = json!({ "type": "doc", "content": [
            { "type": "paragraph", "attrs": { "futureAttr": 3 }, "content": [{ "type": "text", "text": "Hi" }] },
        ]});
        assert!(would_change(&doc, &dropped).is_some(), "the node is missing");
        let no_attr = json!({ "type": "doc", "content": [
            { "type": "futureBlock", "attrs": { "mode": "x" }, "content": [{ "type": "text", "text": "kept" }] },
            { "type": "paragraph", "content": [{ "type": "text", "text": "Hi" }] },
        ]});
        assert!(would_change(&doc, &no_attr).is_some(), "the attribute is missing");
    }

    /// Opened workspace with page `p` open and writable, its document
    /// stamped by a newer Mycel's schema.
    fn with_newer_page() -> Opened {
        let mut opened = with_page_p();
        let doc = stored(json!([{ "type": "paragraph", "content": [{ "type": "text", "text": "Hi" }] }]));
        let map = doc.get_or_insert_map("schema");
        map.insert(&mut doc.transact_mut(), (crate::schema::SCHEMA_VERSION + 1).to_string(), true);
        let update = doc.transact().encode_state_as_update_v1(&StateVector::default());
        opened.store.append(&opened.page_name("p"), &update).unwrap();
        let doc = opened.store.load(&opened.page_name("p")).unwrap();
        opened.pages.insert("p".into(), (doc, true));
        opened
    }

    #[test]
    fn a_page_from_a_newer_schema_should_refuse_every_write() {
        let opened = with_newer_page();
        let blocks = r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Bye"}]}]}"#;
        assert!(edit_page(&opened, "p", blocks).is_err());
        assert!(set_page_attrs(&opened, "p", &json!({ "template": null })).is_err());
        assert!(change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "a.txt", b"x")).is_err());
        let doc = opened.store.load(&opened.page_name("p")).unwrap();
        assert!(super::page_source(&doc).unwrap().contains("Hi"), "nothing was written");
    }

    #[test]
    fn save_should_refuse_a_newer_schema_s_document_and_stamp_others() {
        let store = Store::in_memory();
        let doc = ydoc::new_doc();
        let before = doc.transact().snapshot();
        let text = doc.get_or_insert_text("t");
        yrs::Text::push(&text, &mut doc.transact_mut(), "x");
        assert!(save(&store, "d", &doc, &before).unwrap());
        assert_eq!(crate::schema::version_of(&store.load("d").unwrap()), crate::schema::SCHEMA_VERSION);
        let newer = with_newer_page();
        let doc = &newer.pages["p"].0;
        let before = doc.transact().snapshot();
        yrs::Text::push(&doc.get_or_insert_text("t"), &mut doc.transact_mut(), "x");
        assert!(save(&newer.store, "p", doc, &before).is_err());
    }

    #[test]
    fn writing_a_whole_text_file_should_merge_with_an_edit_made_elsewhere() {
        let opened = with_page_p();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "refs.bib", b"one two")).unwrap();
        let other = replica(&opened.store.load(&opened.page_name("p")).unwrap());
        // Elsewhere: an edit at the start of the file.
        {
            use yrs::Text as _;
            let sources = other.get_or_insert_map("sources");
            let mut txn = other.transact_mut();
            let Some(Out::YText(text)) = sources.get(&txn, "refs.bib") else { panic!("a text") };
            text.insert(&mut txn, 0, "zero ");
        }
        // Here: the file written whole (a view saving its text, not an edit).
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "refs.bib", b"one two three")).unwrap();
        let here = opened.store.load(&opened.page_name("p")).unwrap();
        meet(&here, &other);
        let text = read_page_file(&opened.store, &here, "refs.bib").unwrap().unwrap();
        assert_eq!(String::from_utf8(text).unwrap(), "zero one two three");
    }

    #[test]
    fn writing_a_chapter_kept_as_blocks_should_update_its_blocks_in_place() {
        let opened = with_page_p();
        let doc = opened.store.load(&opened.page_name("p")).unwrap();
        let before = doc.transact().snapshot();
        {
            let sources = doc.get_or_insert_map("sources");
            let mut txn = doc.transact_mut();
            let chapter = sources.insert(&mut txn, "ch1.typ", yrs::XmlFragmentPrelim::default());
            let blocks = json!({ "type": "doc", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "One" }] }] });
            ydoc::update_fragment(&mut txn, &chapter, &blocks);
        }
        save(&opened.store, &opened.page_name("p"), &doc, &before).unwrap();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "ch1.typ", b"One\n\nTwo\n")).unwrap();
        let doc = opened.store.load(&opened.page_name("p")).unwrap();
        let txn = doc.transact();
        let chapter = txn.get_map("sources").unwrap().get(&txn, "ch1.typ").unwrap();
        assert!(matches!(chapter, Out::YXmlFragment(_)), "still blocks");
        drop(txn);
        let text = String::from_utf8(read_page_file(&opened.store, &doc, "ch1.typ").unwrap().unwrap()).unwrap();
        assert!(text.contains("One") && text.contains("Two"), "{text}");
    }

    #[test]
    fn a_new_asset_file_should_carry_its_size_and_a_bare_key_should_still_read() {
        let opened = with_page_p();
        change_page(&opened, "p", |doc| write_page_file(&opened.store, doc, "pic.png", b"\x89PNG....")).unwrap();
        let doc = opened.store.load(&opened.page_name("p")).unwrap();
        {
            let txn = doc.transact();
            let value = txn.get_map("files").unwrap().get(&txn, "pic.png").unwrap();
            assert_eq!(AssetRef::read(&value).unwrap().size, Some(8));
        }
        let key = opened.store.put_asset(b"old").unwrap();
        let files = doc.get_or_insert_map("files");
        files.insert(&mut doc.transact_mut(), "old.png", key.as_str());
        assert_eq!(read_page_file(&opened.store, &doc, "old.png").unwrap().as_deref(), Some(&b"old"[..]));
        let sizes: Vec<f64> = page_file_list(&opened.store, &doc).unwrap().into_iter().map(|f| f.size).collect();
        assert_eq!(sizes, [3.0, 8.0], "a bare key's size comes from the store");
    }

    #[test]
    fn page_links_should_be_kept_on_the_device_not_in_the_index() {
        let opened = empty_workspace();
        tree::create(&opened.index, &no_files(), "a", "A", None, "page", 1).unwrap();
        tree::create(&opened.index, &no_files(), "b", "B", None, "page", 1).unwrap();
        record_links(&opened, "a", &["b".to_owned()]).unwrap();
        assert!(opened.index.transact().get_map("pageLinks").is_none());
        let from: Vec<String> = linked_pages(&opened, "b", false).unwrap().into_iter().map(|p| p.id).collect();
        assert_eq!(from, ["a"]);
    }
}
