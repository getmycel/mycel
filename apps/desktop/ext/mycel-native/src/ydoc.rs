//! A page's blocks in Yjs, as the web app keeps them: Tiptap's ProseMirror
//! document bound to a `Y.XmlFragment` by `@tiptap/y-tiptap`. This is that
//! binding's mapping in Rust (y-tiptap 3.3, `src/lib/utils/`), so the pages
//! this app writes are the ones the web and Tauri apps read, and the other
//! way round:
//!
//! - a node is a `Y.XmlElement` named by its type, with its non-null
//!   attributes (`createTypeFromElementNode`);
//! - neighbouring text nodes are one `Y.XmlText` whose formatting attributes
//!   are the marks, each mark's attributes as its value (`marksToAttributes`).
//!   A mark that may overlap itself (Mycel's `code`: `excludes: ""`) is
//!   stored as `name--<hash of the mark's JSON>`;
//! - reading is `yXmlFragmentToProsemirrorJSON`, writing is
//!   `updateYFragment`: what stayed the same is kept, so an edit is a small
//!   update, as when the web app makes it.
//!
//! Documents count in UTF-16 units, as Yjs does ([`options`]).

use std::collections::HashMap;
use std::sync::Arc;

use mycel_doc_model::kind;
use serde_json::{Map, Value};
use sha2::{Digest as _, Sha256};
use yrs::encoding::write::Write as _;
use yrs::types::Attrs;
use yrs::types::text::YChange;
use yrs::updates::encoder::{Encoder as _, EncoderV1};
use yrs::{
    Any, Doc, OffsetKind, Options, Out, ReadTxn, Text as _, TransactionMut, Xml as _,
    XmlElementPrelim, XmlElementRef, XmlFragment as _, XmlFragmentRef, XmlOut, XmlTextPrelim,
    XmlTextRef,
};

/// Marks that may overlap themselves (`excludes: ""` in the editor's
/// schema), stored under a hashed name.
const OVERLAPPING_MARKS: &[&str] = &["code"];

/// A document's options: offsets in UTF-16 units, as Yjs counts them.
pub(crate) fn options() -> Options {
    Options {
        offset_kind: OffsetKind::Utf16,
        ..Options::default()
    }
}

/// A new document with [`options`].
pub(crate) fn new_doc() -> Doc {
    Doc::with_options(options())
}

/// `value` as JSON, as JS would see it: whole numbers as integers.
pub(crate) fn any_to_json(value: &Any) -> Value {
    match value {
        Any::Null | Any::Undefined => Value::Null,
        Any::Bool(b) => Value::Bool(*b),
        Any::Number(n) => match *n {
            yrs::Number::Int(i) => Value::from(i),
            yrs::Number::Float(f)
                if f.fract() == 0.0 && f.abs() <= yrs::Number::F64_MAX_SAFE_INTEGER =>
            {
                Value::from(f as i64)
            }
            yrs::Number::Float(f) => {
                serde_json::Number::from_f64(f).map_or(Value::Null, Value::Number)
            }
        },
        Any::String(s) => Value::String(s.to_string()),
        // Never in a page; JSON has no bytes.
        Any::Buffer(_) => Value::Null,
        Any::Array(items) => Value::Array(items.iter().map(any_to_json).collect()),
        Any::Map(map) => Value::Object(
            map.iter()
                .map(|(k, v)| (k.clone(), any_to_json(v)))
                .collect(),
        ),
    }
}

/// JSON `value` as a Yjs value. Numbers stay numbers in JS: whole ones in
/// JS's safe range go as integers (Yjs's encoding then picks a varint or a
/// float, never a BigInt), others as floats.
pub(crate) fn json_to_any(value: &Value) -> Any {
    match value {
        Value::Null => Any::Null,
        Value::Bool(b) => Any::Bool(*b),
        Value::Number(n) => match n.as_i64() {
            Some(i)
                if (yrs::Number::I64_MIN_SAFE_INTEGER..=yrs::Number::I64_MAX_SAFE_INTEGER)
                    .contains(&i) =>
            {
                Any::Number(yrs::Number::Int(i))
            }
            _ => Any::Number(yrs::Number::Float(n.as_f64().unwrap_or(0.0))),
        },
        Value::String(s) => Any::String(s.as_str().into()),
        Value::Array(items) => Any::Array(items.iter().map(json_to_any).collect()),
        Value::Object(map) => Any::Map(Arc::new(
            map.iter()
                .map(|(k, v)| (k.clone(), json_to_any(v)))
                .collect(),
        )),
    }
}

fn out_to_json<T: ReadTxn>(value: &Out, txn: &T) -> Value {
    match value {
        Out::Any(any) => any_to_json(any),
        // Element attributes are plain values; a shared type here isn't Tiptap's.
        other => Value::String(Out::to_string(other.clone(), txn)),
    }
}

/// A mark's name from its Yjs attribute name (`code--AbCd1234` → `code`):
/// y-tiptap's `yattr2markname`.
fn mark_name(attr: &str) -> &str {
    match attr.rsplit_once("--") {
        Some((name, hash))
            if hash.len() == 8
                && hash
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'=')) =>
        {
            name
        }
        _ => attr,
    }
}

/// The ProseMirror JSON of `fragment`: y-tiptap's
/// `yXmlFragmentToProsemirrorJSON` (no schema: attributes the schema would
/// default are left out where the document doesn't have them).
pub(crate) fn fragment_to_json<T: ReadTxn>(fragment: &XmlFragmentRef, txn: &T) -> Value {
    let content: Vec<Value> = fragment
        .children(txn)
        .flat_map(|child| node_to_json(&child, txn))
        .collect();
    serde_json::json!({ "type": "doc", "content": content })
}

fn node_to_json<T: ReadTxn>(node: &XmlOut, txn: &T) -> Vec<Value> {
    match node {
        XmlOut::Text(text) => text_to_json(text, txn),
        XmlOut::Element(element) => {
            let mut out = Map::new();
            out.insert("type".into(), Value::String(element.tag().to_string()));
            let attrs: Map<String, Value> = element
                .attributes(txn)
                .map(|(key, value)| (key.to_owned(), out_to_json(&value, txn)))
                .collect();
            if !attrs.is_empty() {
                out.insert("attrs".into(), Value::Object(attrs));
            }
            // By its Yjs children, as y-tiptap does: an element holding an
            // empty text has `content: []`.
            if element.len(txn) > 0 {
                let content: Vec<Value> = element
                    .children(txn)
                    .flat_map(|c| node_to_json(&c, txn))
                    .collect();
                out.insert("content".into(), Value::Array(content));
            }
            vec![Value::Object(out)]
        }
        // A fragment inside a fragment isn't Tiptap's.
        XmlOut::Fragment(_) => Vec::new(),
    }
}

/// `text`'s runs as ProseMirror text nodes.
fn text_to_json<T: ReadTxn>(text: &XmlTextRef, txn: &T) -> Vec<Value> {
    runs(text, txn)
        .into_iter()
        .map(|(insert, attrs)| {
            let mut node = Map::new();
            node.insert("type".into(), "text".into());
            node.insert("text".into(), Value::String(insert));
            if let Some(attrs) = attrs {
                let marks: Vec<Value> = attrs
                    .iter()
                    .map(|(key, value)| {
                        let mut mark = Map::new();
                        mark.insert("type".into(), Value::String(mark_name(key).to_owned()));
                        if let Value::Object(own) = any_to_json(value)
                            && !own.is_empty()
                        {
                            mark.insert("attrs".into(), Value::Object(own));
                        }
                        Value::Object(mark)
                    })
                    .collect();
                node.insert("marks".into(), Value::Array(marks));
            }
            Value::Object(node)
        })
        .collect()
}

/// `text`'s delta: each run's string and formatting attributes.
fn runs<T: ReadTxn>(text: &XmlTextRef, txn: &T) -> Vec<(String, Option<Box<Attrs>>)> {
    text.diff(txn, YChange::identity)
        .into_iter()
        .filter_map(|diff| match diff.insert {
            Out::Any(Any::String(s)) => Some((s.to_string(), diff.attributes)),
            // Embeds aren't Tiptap's.
            _ => None,
        })
        .collect()
}

// ---- Writing: y-tiptap's `updateYFragment`. ----

/// A child of a ProseMirror node as y-tiptap groups them
/// (`normalizePNodeContent`): an element, or a run of neighbouring text
/// nodes (one `Y.XmlText`).
enum PChild<'a> {
    Element(&'a Value),
    Text(Vec<&'a Value>),
}

fn normalize(node: &Value) -> Vec<PChild<'_>> {
    let mut out = Vec::new();
    for child in node["content"].as_array().into_iter().flatten() {
        if child["type"] == "text" {
            match out.last_mut() {
                Some(PChild::Text(run)) => run.push(child),
                _ => out.push(PChild::Text(vec![child])),
            }
        } else {
            out.push(PChild::Element(child));
        }
    }
    out
}

fn node_type(node: &Value) -> &str {
    node["type"].as_str().unwrap_or("")
}

fn attrs_of(node: &Value) -> Option<&Map<String, Value>> {
    node["attrs"].as_object()
}

/// Whether `value` is what the editor gives attribute `key` of a `kind`
/// node by default where Mycel's document leaves it out: a table cell's
/// span of 1 (`crates/doc-model` writes a span only above 1; the editor's
/// cells default theirs to 1).
fn is_editor_default(kind: &str, key: &str, value: &Value) -> bool {
    matches!(kind, kind::TABLE_CELL | kind::TABLE_HEADER)
        && matches!(key, "colspan" | "rowspan")
        && value.as_i64() == Some(1)
}

/// Attribute `key` of a `kind` node as it counts: no value for `null` and
/// for [`is_editor_default`]. Here this port differs from y-tiptap, which
/// would write the editor's defaults: so a page stored either way, with a
/// span of 1 or none, writes back from the editor as no change.
fn attr_value<'a>(kind: &str, key: &str, value: Option<&'a Value>) -> Option<&'a Value> {
    value.filter(|v| !v.is_null() && !is_editor_default(kind, key, v))
}

/// y-tiptap's `equalAttrs` for a `kind` node or mark: the same keys with a
/// value ([`attr_value`]), the same values; objects compared alike, all the
/// way down.
fn equal_attrs(kind: &str, a: Option<&Map<String, Value>>, b: Option<&Map<String, Value>>) -> bool {
    let empty = Map::new();
    let (a, b) = (a.unwrap_or(&empty), b.unwrap_or(&empty));
    let set = |m: &Map<String, Value>| m.iter().filter(|(k, v)| attr_value(kind, k, Some(v)).is_some()).count();
    set(a) == set(b)
        && a.iter().filter(|(k, v)| attr_value(kind, k, Some(v)).is_some()).all(|(key, l)| {
            key == "ychange"
                || match (l, attr_value(kind, key, b.get(key))) {
                    (Value::Object(l), Some(Value::Object(r))) => equal_attrs("", Some(l), Some(r)),
                    (l, Some(r)) => l == r,
                    (_, None) => false,
                }
        })
}

fn element_attrs<T: ReadTxn>(element: &XmlElementRef, txn: &T) -> Map<String, Value> {
    element
        .attributes(txn)
        .map(|(key, value)| (key.to_owned(), out_to_json(&value, txn)))
        .collect()
}

/// y-tiptap's `equalYTypePNode`.
fn equal_node<T: ReadTxn>(y: &XmlOut, p: &PChild<'_>, txn: &T) -> bool {
    match (y, p) {
        (XmlOut::Element(element), PChild::Element(node))
            if *element.tag().as_ref() == *node_type(node) =>
        {
            let children = normalize(node);
            element.len(txn) as usize == children.len()
                && equal_attrs(node_type(node), Some(&element_attrs(element, txn)), attrs_of(node))
                && element
                    .children(txn)
                    .zip(&children)
                    .all(|(y, p)| equal_node(&y, p, txn))
        }
        (XmlOut::Text(text), PChild::Text(run)) => equal_text(text, run, txn),
        _ => false,
    }
}

fn marks_of(node: &Value) -> Vec<&Value> {
    node["marks"]
        .as_array()
        .map(|m| m.iter().collect())
        .unwrap_or_default()
}

/// y-tiptap's `equalYTextPText`.
fn equal_text<T: ReadTxn>(text: &XmlTextRef, run: &[&Value], txn: &T) -> bool {
    let delta = runs(text, txn);
    delta.len() == run.len()
        && delta.iter().zip(run).all(|((insert, attrs), node)| {
            let marks = marks_of(node);
            let attrs = attrs.as_deref().cloned().unwrap_or_default();
            node["text"].as_str() == Some(insert.as_str())
                && attrs.len() == marks.len()
                && attrs.iter().all(|(key, value)| {
                    marks
                        .iter()
                        .find(|m| node_type(m) == mark_name(key))
                        .is_some_and(|mark| {
                            let value = any_to_json(value);
                            equal_attrs(node_type(mark), value.as_object(), attrs_of(mark))
                        })
                })
        })
}

/// lib0's `encodeAny` of a mark's JSON as ProseMirror's `Mark.toJSON` makes
/// it: `{ type }`, then `attrs` when it has any (key order matters).
fn mark_json_bytes(mark: &Value) -> Vec<u8> {
    let mut encoder = EncoderV1::new();
    let attrs = attrs_of(mark).filter(|a| !a.is_empty());
    // TYPE 118: an object, its key count, then each key and value.
    encoder.write_u8(118);
    encoder.write_var(1 + u32::from(attrs.is_some()));
    encoder.write_string("type");
    Any::String(node_type(mark).into()).encode(&mut encoder);
    if let Some(attrs) = attrs {
        encoder.write_string("attrs");
        json_to_any(&Value::Object(attrs.clone())).encode(&mut encoder);
    }
    encoder.to_vec()
}

/// y-tiptap's `hashOfJSON`: SHA-256, folded to 6 bytes, in base64.
fn hash_of_mark(mark: &Value) -> String {
    use base64::Engine as _;
    let mut digest = Sha256::digest(mark_json_bytes(mark)).to_vec();
    for i in 6..digest.len() {
        digest[i % 6] ^= digest[i];
    }
    base64::engine::general_purpose::STANDARD.encode(&digest[..6])
}

/// y-tiptap's `marksToAttributes`.
fn marks_to_attrs(node: &Value) -> Attrs {
    marks_of(node)
        .into_iter()
        .filter(|mark| node_type(mark) != "ychange")
        .map(|mark| {
            let name = node_type(mark);
            let key = if OVERLAPPING_MARKS.contains(&name) {
                format!("{name}--{}", hash_of_mark(mark))
            } else {
                name.to_owned()
            };
            let value = json_to_any(&Value::Object(attrs_of(mark).cloned().unwrap_or_default()));
            (Arc::from(key), value)
        })
        .collect()
}

fn utf16_len(s: &str) -> u32 {
    s.encode_utf16().count() as u32
}

/// Fills new element `element` with `node`'s attributes and content.
fn fill_element(txn: &mut TransactionMut, element: &XmlElementRef, node: &Value) {
    let kind = node_type(node);
    for (key, value) in attrs_of(node).into_iter().flatten() {
        if let Some(value) = attr_value(kind, key, Some(value))
            && key != "ychange"
        {
            element.insert_attribute(txn, key.as_str(), json_to_any(value));
        }
    }
    for (index, child) in normalize(node).iter().enumerate() {
        insert_child(txn, element, index as u32, child);
    }
}

/// Inserts `child` at `index` of `parent`: y-tiptap's
/// `createTypeFromTextOrElementNode`.
fn insert_child<P: yrs::XmlFragment>(
    txn: &mut TransactionMut,
    parent: &P,
    index: u32,
    child: &PChild<'_>,
) {
    match child {
        PChild::Element(node) => {
            let element = parent.insert(txn, index, XmlElementPrelim::empty(node_type(node)));
            fill_element(txn, &element, node);
        }
        PChild::Text(run) => {
            let text = parent.insert(txn, index, XmlTextPrelim::new(""));
            let mut at = 0;
            for node in run {
                let insert = node["text"].as_str().unwrap_or("");
                text.insert_with_attributes(txn, at, insert, marks_to_attrs(node));
                at += utf16_len(insert);
            }
        }
    }
}

/// y-tiptap's `updateYText`: the changed middle replaced, then every run
/// formatted with its marks (and the attributes it no longer has removed).
fn update_text(txn: &mut TransactionMut, text: &XmlTextRef, run: &[&Value]) {
    let delta = runs(text, txn);
    let mut stale: Attrs = HashMap::new();
    for (_, attrs) in &delta {
        for key in attrs.iter().flat_map(|a| a.keys()) {
            stale.insert(Arc::clone(key), Any::Null);
        }
    }
    let now: String = delta.iter().map(|(s, _)| s.as_str()).collect();
    let wanted: String = run
        .iter()
        .map(|n| n["text"].as_str().unwrap_or(""))
        .collect();
    let (index, removed, inserted) = simple_diff(&now, &wanted);
    if removed > 0 {
        text.remove_range(txn, index, removed);
    }
    if !inserted.is_empty() {
        text.insert(txn, index, &inserted);
    }
    let mut at = 0;
    for node in run {
        let len = utf16_len(node["text"].as_str().unwrap_or(""));
        let mut attrs = stale.clone();
        attrs.extend(marks_to_attrs(node));
        text.format(txn, at, len, attrs);
        at += len;
    }
}

/// lib0's `simpleDiffString`: where `a` and `b` differ, as (start in UTF-16
/// units, UTF-16 units removed, text inserted), split on characters.
pub(crate) fn simple_diff(a: &str, b: &str) -> (u32, u32, String) {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let left = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let right = a[left..]
        .iter()
        .rev()
        .zip(b[left..].iter().rev())
        .take_while(|(x, y)| x == y)
        .count();
    let units = |chars: &[char]| chars.iter().map(|c| c.len_utf16() as u32).sum::<u32>();
    (
        units(&a[..left]),
        units(&a[left..a.len() - right]),
        b[left..b.len() - right].iter().collect(),
    )
}

/// y-tiptap's `computeChildEqualityFactor`, without its mapping.
fn equality_factor<T: ReadTxn>(element: &XmlElementRef, node: &Value, txn: &T) -> usize {
    let y: Vec<XmlOut> = element.children(txn).collect();
    let p = normalize(node);
    let min = y.len().min(p.len());
    let left = (0..min)
        .take_while(|&i| equal_node(&y[i], &p[i], txn))
        .count();
    let right = (0..min - left)
        .take_while(|&i| equal_node(&y[y.len() - 1 - i], &p[p.len() - 1 - i], txn))
        .count();
    left + right
}

/// Makes `fragment` hold document `doc` (ProseMirror JSON): y-tiptap's
/// `updateYFragment` from the document down.
pub(crate) fn update_fragment(txn: &mut TransactionMut, fragment: &XmlFragmentRef, doc: &Value) {
    update_children(txn, fragment, doc);
}

fn update_element(txn: &mut TransactionMut, element: &XmlElementRef, node: &Value) {
    let had = element_attrs(element, txn);
    let empty = Map::new();
    let wanted = attrs_of(node).unwrap_or(&empty);
    let kind = node_type(node);
    for (key, value) in wanted {
        let value = attr_value(kind, key, Some(value));
        if value == attr_value(kind, key, had.get(key)) {
            continue;
        }
        match value {
            None if had.contains_key(key) => element.remove_attribute(txn, &key.as_str()),
            Some(value) if key != "ychange" => {
                element.insert_attribute(txn, key.as_str(), json_to_any(value));
            }
            _ => {}
        }
    }
    for (key, value) in &had {
        if !wanted.contains_key(key) && attr_value(kind, key, Some(value)).is_some() {
            element.remove_attribute(txn, &key.as_str());
        }
    }
    update_children(txn, element, node);
}

fn update_children<P: yrs::XmlFragment>(txn: &mut TransactionMut, parent: &P, node: &Value) {
    let p = normalize(node);
    let y: Vec<XmlOut> = parent.children(txn).collect();
    let min = p.len().min(y.len());
    let mut left = (0..min)
        .take_while(|&i| equal_node(&y[i], &p[i], txn))
        .count();
    let mut right = (0..min.saturating_sub(left + 1))
        .take_while(|&i| equal_node(&y[y.len() - 1 - i], &p[p.len() - 1 - i], txn))
        .count();
    // The middle: update in place where the kinds match, else replace.
    while y.len() - left - right > 0 && p.len() - left - right > 0 {
        let (left_y, left_p) = (&y[left], &p[left]);
        let (right_y, right_p) = (&y[y.len() - right - 1], &p[p.len() - right - 1]);
        if let (XmlOut::Text(text), PChild::Text(run)) = (left_y, left_p) {
            if !equal_text(text, run, txn) {
                update_text(txn, text, run);
            }
            left += 1;
            continue;
        }
        let matches = |y: &XmlOut, p: &PChild<'_>| match (y, p) {
            (XmlOut::Element(e), PChild::Element(n)) => *e.tag().as_ref() == *node_type(n),
            _ => false,
        };
        let mut update_left = matches(left_y, left_p);
        let mut update_right = matches(right_y, right_p);
        if let (
            true,
            true,
            XmlOut::Element(le),
            PChild::Element(ln),
            XmlOut::Element(re),
            PChild::Element(rn),
        ) = (update_left, update_right, left_y, left_p, right_y, right_p)
        {
            if equality_factor(le, ln, txn) < equality_factor(re, rn, txn) {
                update_left = false;
            } else {
                update_right = false;
            }
        }
        if update_left && let (XmlOut::Element(element), PChild::Element(node)) = (left_y, left_p) {
            update_element(txn, element, node);
            left += 1;
            continue;
        }
        if update_right
            && let (XmlOut::Element(element), PChild::Element(node)) = (right_y, right_p)
        {
            update_element(txn, element, node);
            right += 1;
            continue;
        }
        parent.remove_range(txn, left as u32, 1);
        insert_child(txn, parent, left as u32, left_p);
        left += 1;
    }
    let removed = y.len() - left - right;
    if y.len() == 1
        && p.is_empty()
        && let XmlOut::Text(text) = &y[0]
    {
        let len = text.len(txn);
        text.remove_range(txn, 0, len);
    } else if removed > 0 {
        parent.remove_range(txn, left as u32, removed as u32);
    }
    for (offset, child) in p[left..p.len() - right].iter().enumerate() {
        insert_child(txn, parent, (left + offset) as u32, child);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use yrs::{Transact as _, Update, updates::decoder::Decode as _};

    fn page() -> Value {
        json!({ "type": "doc", "content": [
            { "type": "heading", "attrs": { "level": 1 }, "content": [{ "type": "text", "text": "Title" }] },
            { "type": "paragraph", "content": [
                { "type": "text", "text": "Plain, " },
                { "type": "text", "text": "bold", "marks": [{ "type": "bold" }] },
                { "type": "text", "text": " and " },
                { "type": "text", "text": "x+1", "marks": [{ "type": "code" }] },
                { "type": "text", "text": " 🍄 end." },
            ]},
            { "type": "taskList", "content": [
                { "type": "taskItem", "attrs": { "checked": true }, "content": [
                    { "type": "paragraph", "content": [{ "type": "text", "text": "Done" }] },
                ]},
            ]},
        ]})
    }

    fn filled(doc_json: &Value) -> Doc {
        let doc = new_doc();
        let fragment = doc.get_or_insert_xml_fragment("default");
        update_fragment(&mut doc.transact_mut(), &fragment, doc_json);
        doc
    }

    /// Writes `json` into `doc`: the fragment first, as `get_or_insert` waits for
    /// an open write transaction.
    fn write(doc: &Doc, json: &Value) {
        let fragment = doc.get_or_insert_xml_fragment("default");
        update_fragment(&mut doc.transact_mut(), &fragment, json);
    }

    fn json_of(doc: &Doc) -> Value {
        let fragment = doc.get_or_insert_xml_fragment("default");
        fragment_to_json(&fragment, &doc.transact())
    }

    #[test]
    fn a_page_goes_into_yjs_and_back_unchanged() {
        let doc = filled(&page());
        let mut back = json_of(&doc);
        // y-tiptap names an overlapping mark by its hash; read back, it is the mark.
        assert_eq!(
            back,
            page(),
            "{}",
            serde_json::to_string_pretty(&back).unwrap()
        );
        back["content"][0]["attrs"]["level"] = json!(2);
        write(&doc, &back);
        assert_eq!(json_of(&doc), back);
    }

    #[test]
    fn writing_the_same_page_changes_nothing() {
        let doc = filled(&page());
        let before = doc.transact().state_vector();
        write(&doc, &page());
        assert_eq!(doc.transact().state_vector(), before);
    }

    #[test]
    fn typing_a_letter_is_a_small_update() {
        let doc = filled(&page());
        let before = doc.transact().state_vector();
        let base = doc
            .transact()
            .encode_state_as_update_v1(&yrs::StateVector::default());
        let mut edited = page();
        edited["content"][1]["content"][4]["text"] = json!(" 🍄 the end.");
        write(&doc, &edited);
        assert_eq!(json_of(&doc), edited);
        let update = doc.transact().encode_state_as_update_v1(&before);
        assert!(update.len() < 40, "a {}-byte update", update.len());
        // A copy of the page as it was that gets the update reads the same page.
        let other = new_doc();
        other.get_or_insert_xml_fragment("default");
        for bytes in [&base, &update] {
            other
                .transact_mut()
                .apply_update(Update::decode_v1(bytes).unwrap())
                .unwrap();
        }
        assert_eq!(json_of(&other), edited);
    }

    #[test]
    fn marks_change_on_the_text_they_cover() {
        let doc = filled(&page());
        let mut edited = page();
        edited["content"][1]["content"] = json!([
            { "type": "text", "text": "Plain, bold", "marks": [{ "type": "italic" }] },
            { "type": "text", "text": " and x+1 🍄 end." },
        ]);
        write(&doc, &edited);
        assert_eq!(json_of(&doc), edited);
    }

    #[test]
    fn blocks_are_added_removed_and_moved() {
        let doc = filled(&page());
        let mut edited = page();
        let blocks = edited["content"].as_array_mut().unwrap();
        let heading = blocks.remove(0);
        blocks.push(heading);
        blocks.insert(1, json!({ "type": "horizontalRule" }));
        write(&doc, &edited);
        assert_eq!(json_of(&doc), edited);
    }

    #[test]
    fn hashed_mark_names_read_as_their_mark() {
        assert_eq!(mark_name("code--AbC+/=12"), "code");
        assert_eq!(mark_name("my--mark"), "my--mark");
    }
}
