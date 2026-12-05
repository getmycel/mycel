//! The workspace: Mycel's pages, as the web and desktop apps keep them
//! (`packages/store`): an index document (`mycel-index`) whose `pages` map
//! lists every page and folder, and a Yjs document per page
//! (`mycel-page-<id>`) holding its blocks (`default`), its document
//! attributes (`attrs`: the template), its binary files (`files`: path →
//! asset key) and its text files (`sources`: path → text or blocks).
//!
//! The editor gets a page's blocks straight from Yjs, and its edits go back
//! the same way (`ydoc`), never through Typst. A page whose blocks the
//! editor doesn't give back unchanged ([`Pages::check`]) opens read-only, so
//! nothing the editor can't show is written away.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use nsh_core::prelude::*;
use serde_json::{Map as JsonMap, Value};
use yrs::updates::decoder::Decode as _;
use yrs::{
    Any, Doc, GetString as _, Map as _, MapRef, Out, ReadTxn as _, StateVector, Transact as _,
    Update,
};

use crate::store::{self, Store};
use crate::ydoc;

const INDEX: &str = "mycel-index";

fn page_doc_name(id: &str) -> String {
    format!("mycel-page-{id}")
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The workspace's database and its index, opened on first use.
struct Opened {
    store: Store,
    index: Doc,
    /// The pages opened, by id: their documents and whether edits are
    /// written to them.
    pages: HashMap<String, (Doc, bool)>,
}

static WORKSPACE: Mutex<Option<Arc<Mutex<Opened>>>> = Mutex::new(None);

/// The workspace, opened from this app's `mycel.sqlite`; a new one starts
/// as a copy of the desktop app's (`store::desktop_database`).
fn workspace(sys: &System) -> Result<Arc<Mutex<Opened>>, String> {
    let mut slot = lock(&WORKSPACE);
    if let Some(opened) = &*slot {
        return Ok(Arc::clone(opened));
    }
    let dir = sys.data_dir.as_ref().ok_or("this app has no data folder")?;
    let store = Store::open(
        &dir.join("mycel.sqlite"),
        store::desktop_database(dir).as_deref(),
    )?;
    let index = store.load(INDEX)?;
    let opened = Arc::new(Mutex::new(Opened {
        store,
        index,
        pages: HashMap::new(),
    }));
    *slot = Some(Arc::clone(&opened));
    Ok(opened)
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
    /// The file on disk a desktop app's open file page stands for; such
    /// pages aren't in the tree.
    pub file: Option<String>,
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

/// The value of index entry `meta`, a JS object.
fn meta_json(meta: &Out) -> Option<JsonMap<String, Value>> {
    match meta {
        Out::Any(any) => match ydoc::any_to_json(any) {
            Value::Object(map) => Some(map),
            _ => None,
        },
        _ => None,
    }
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
        file: text("file"),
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
        for (path, key) in map.iter(&txn) {
            if let Out::Any(Any::String(key)) = key
                && let Ok(Some(bytes)) = store.asset(&key)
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
    let before = copy.transact().state_vector();
    let was = ydoc::fragment_to_json(&fragment, &copy.transact());
    ydoc::update_fragment(&mut copy.transact_mut(), &fragment, blocks);
    if copy.transact().state_vector() == before {
        return None;
    }
    let now = ydoc::fragment_to_json(&fragment, &copy.transact());
    Some(first_difference(&was, &now, "").unwrap_or_else(|| "its structure".into()))
}

/// The title Mycel gives a page from its content: its first heading, else
/// its first text, at most 80 characters (the web app's `autoTitle`,
/// without the template's `title`).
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

/// Writes what `doc` changed since `before` as an update of document `name`.
fn save(store: &Store, name: &str, doc: &Doc, before: &StateVector) -> Result<bool, String> {
    let update = doc.transact().encode_state_as_update_v1(before);
    // An update without changes still holds an empty header.
    if doc.transact().state_vector() == *before {
        return Ok(false);
    }
    store.append(name, &update)?;
    Ok(true)
}

/// Notes in the index that page `id` changed (the store's `touch`): its
/// time, and its title unless the user named it.
fn touch(opened: &Opened, id: &str, title: Option<String>) -> Result<(), String> {
    let pages: MapRef = opened.index.get_or_insert_map("pages");
    let before = opened.index.transact().state_vector();
    {
        let mut txn = opened.index.transact_mut();
        let Some(mut meta) = pages.get(&txn, id).as_ref().and_then(meta_json) else {
            return Ok(());
        };
        if meta.get("titleSource").and_then(Value::as_str) != Some("manual")
            && let Some(title) = title
        {
            meta.insert("title".into(), Value::String(title));
        }
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        meta.insert("updatedAt".into(), Value::from(now));
        pages.insert(&mut txn, id, ydoc::json_to_any(&Value::Object(meta)));
    }
    save(&opened.store, INDEX, &opened.index, &before).map(drop)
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
        let txn = opened.index.transact();
        let Some(pages) = txn.get_map("pages") else {
            return Ok(Vec::new());
        };
        let mut list: Vec<PageInfo> = pages
            .iter(&txn)
            .filter_map(|(_, meta)| meta_json(&meta))
            .map(|meta| info(&meta))
            .filter(|p| p.file.is_none())
            .collect();
        list.sort_by(|a, b| a.order.total_cmp(&b.order).then_with(|| a.id.cmp(&b.id)));
        Ok(list)
    }

    /// Opens page `id`: its blocks for the editor, its Typst for the
    /// preview, and its files given to engine `engine_id`.
    pub async fn open(id: String, engine_id: u32, sys: System) -> Result<Page, String> {
        let workspace = workspace(&sys)?;
        let engine = crate::engine(engine_id);
        blocking(move || {
            let (doc, blocks, source, files, title) = {
                let opened = lock(&workspace);
                let doc = opened.store.load(&page_doc_name(&id))?;
                let (blocks, source, files) = open_doc(&opened.store, &doc)?;
                let txn = opened.index.transact();
                let title = txn
                    .get_map("pages")
                    .and_then(|pages| pages.get(&txn, &id))
                    .as_ref()
                    .and_then(meta_json)
                    .map(|meta| info(&meta).title)
                    .unwrap_or_else(|| "Untitled".into());
                (doc, blocks, source, files, title)
            };
            // Not under the workspace's lock: the engine may be compiling,
            // and the UI thread's calls (`check`, `edit`) take that lock.
            let files = crate::files::give(engine_id, &engine, &files)?;
            lock(&workspace).pages.insert(id.clone(), (doc, false));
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
    /// no change (or the page was empty), else where it would differ. Edits
    /// are written only after this said `null`.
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
        let reason = if empty {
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
        let (doc, writable) = opened
            .pages
            .get(&id)
            .ok_or_else(|| format!("page {id} isn't open"))?;
        let json = blocks_from_editor(&blocks)?;
        if !*writable {
            return Err(format!("page {id} is read-only here"));
        }
        let before = doc.transact().state_vector();
        let fragment = doc.get_or_insert_xml_fragment("default");
        ydoc::update_fragment(&mut doc.transact_mut(), &fragment, &json);
        if save(&opened.store, &page_doc_name(&id), doc, &before)? {
            touch(&opened, &id, auto_title(&json))?;
        }
        typst_of(&page_node(doc)?)
    }

    /// Closes page `id`: its document is let go (its edits are saved as
    /// they are made).
    pub fn close(id: String, sys: System) -> Result<(), String> {
        let workspace = workspace(&sys)?;
        lock(&workspace).pages.remove(&id);
        Ok(())
    }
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
}
