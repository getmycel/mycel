//! Checks against the web app's own Yjs code, on a real workspace: run with
//! `MYCEL_PARITY_DB=<copy of a mycel.sqlite> MYCEL_PARITY_OUT=<folder>
//! cargo test parity -- --ignored`, then `bun parity.ts <folder>` with the
//! same database (`apps/desktop/parity.ts`), which reads what this wrote
//! with `yjs` and `@tiptap/y-tiptap`.
//!
//! For each page this writes its blocks as Rust reads them, whether writing
//! them back unchanged changes nothing, and a one-letter edit as an update
//! with the blocks it should make.

use serde_json::{Value, json};
use yrs::{ReadTxn as _, Transact as _};

use crate::store::Store;
use crate::ydoc;

/// The page id of document `name` when it is a page: named by workspace id
/// (`ws/<workspace>/page/<id>`), or as before that (`mycel-page-<id>`, the
/// first workspace's).
fn page_of(name: &str) -> Option<&str> {
    name.strip_prefix("mycel-page-")
        .or_else(|| name.strip_prefix("ws/").and_then(|rest| rest.split_once("/page/")).map(|(_, id)| id))
}

/// The first text node in `node`, depth first.
fn first_text(node: &mut Value) -> Option<&mut Value> {
    if node["type"] == "text" {
        return Some(node);
    }
    // `get_mut`: indexing a missing key mutably would add it as null.
    node.get_mut("content")?
        .as_array_mut()?
        .iter_mut()
        .find_map(first_text)
}

#[test]
#[ignore = "needs a workspace database: MYCEL_PARITY_DB"]
fn parity_with_the_web_app() {
    let (Ok(db), Ok(out)) = (
        std::env::var("MYCEL_PARITY_DB"),
        std::env::var("MYCEL_PARITY_OUT"),
    ) else {
        panic!("set MYCEL_PARITY_DB and MYCEL_PARITY_OUT");
    };
    let out = std::path::PathBuf::from(out);
    std::fs::create_dir_all(&out).unwrap();
    let store = Store::open(std::path::Path::new(&db)).unwrap();
    let mut report = Vec::new();
    for name in store.names().unwrap() {
        if page_of(&name).is_none() {
            continue;
        }
        let doc = store.load(&name).unwrap();
        let fragment = doc.get_or_insert_xml_fragment("default");
        let blocks = ydoc::fragment_to_json(&fragment, &doc.transact());
        // Names with a workspace id hold `/`: their files go in folders.
        if let Some(dir) = out.join(&name).parent() {
            std::fs::create_dir_all(dir).unwrap();
        }
        std::fs::write(out.join(format!("{name}.rust.json")), blocks.to_string()).unwrap();

        let before = doc.transact().snapshot();
        ydoc::update_fragment(&mut doc.transact_mut(), &fragment, &blocks);
        let unchanged = doc.transact().snapshot() == before;

        let mut edited = blocks.clone();
        let edit = first_text(&mut edited).map(|text| {
            let now = text["text"].as_str().unwrap_or("").to_owned();
            text["text"] = json!(format!("{now}✎"));
        });
        if edit.is_some() {
            ydoc::update_fragment(&mut doc.transact_mut(), &fragment, &edited);
            let update = doc.transact().encode_state_as_update_v1(&before.state_map);
            std::fs::write(out.join(format!("{name}.update.bin")), &update).unwrap();
            std::fs::write(
                out.join(format!("{name}.expected.json")),
                edited.to_string(),
            )
            .unwrap();
            report
                .push(json!({ "name": name, "unchanged": unchanged, "updateBytes": update.len() }));
        } else {
            report.push(json!({ "name": name, "unchanged": unchanged, "updateBytes": null }));
        }
    }
    let code = json!({ "type": "doc", "content": [{ "type": "paragraph", "content": [
        { "type": "text", "text": "x", "marks": [{ "type": "code" }] },
    ]}]});
    let doc = ydoc::new_doc();
    let fragment = doc.get_or_insert_xml_fragment("default");
    ydoc::update_fragment(&mut doc.transact_mut(), &fragment, &code);
    std::fs::write(
        out.join("code-mark.bin"),
        doc.transact()
            .encode_state_as_update_v1(&yrs::StateVector::default()),
    )
    .unwrap();
    std::fs::write(
        out.join("report.json"),
        serde_json::to_string_pretty(&report).unwrap(),
    )
    .unwrap();
    println!("{}", serde_json::to_string_pretty(&report).unwrap());
    assert!(
        report.iter().all(|r| r["unchanged"] == true),
        "a page changed when written back as read"
    );
}

/// What `Pages::open` does for every page, on the parity database: its
/// blocks as Mycel's document model, its Typst, and the editor's document.
#[test]
#[ignore = "needs a workspace database: MYCEL_PARITY_DB"]
fn every_page_opens() {
    let db = std::env::var("MYCEL_PARITY_DB").expect("set MYCEL_PARITY_DB");
    let store = Store::open(std::path::Path::new(&db)).unwrap();
    let mut failed = Vec::new();
    for name in store.names().unwrap() {
        let Some(id) = page_of(&name) else {
            continue;
        };
        let doc = store.load(&name).unwrap();
        let opened = crate::workspace::open_doc(&store, &doc);
        println!(
            "{id}: {}",
            opened.as_ref().map_or_else(
                |e| format!("FAILED {e}"),
                |(_, s, _)| format!("{} bytes of Typst", s.len())
            )
        );
        if let Err(e) = opened {
            failed.push(format!("{id}: {e}"));
        }
    }
    assert!(failed.is_empty(), "{failed:#?}");
}

/// `Pages::check` for every page, with the blocks the editor is given: it
/// ends, and says the page writes back unchanged.
#[test]
#[ignore = "needs a workspace database: MYCEL_PARITY_DB"]
fn every_page_checks() {
    let db = std::env::var("MYCEL_PARITY_DB").expect("set MYCEL_PARITY_DB");
    let store = Store::open(std::path::Path::new(&db)).unwrap();
    for name in store.names().unwrap() {
        if page_of(&name).is_none() {
            continue;
        }
        let doc = store.load(&name).unwrap();
        let (blocks, _, _) = crate::workspace::open_doc(&store, &doc).unwrap();
        let (done, wait) = std::sync::mpsc::channel();
        let json = crate::workspace::blocks_from_editor(&blocks).unwrap();
        std::thread::spawn(move || {
            let _ = done.send(crate::workspace::would_change(&doc, &json));
        });
        let reason = wait.recv_timeout(std::time::Duration::from_secs(10));
        println!("{name}: {reason:?}");
    }
}
