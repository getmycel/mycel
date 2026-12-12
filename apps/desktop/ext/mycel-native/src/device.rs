//! What a workspace keeps on this device only, never in its shared
//! documents: the plugins installed (each grants the hosts its manifest
//! names) and the hosts the user allowed, and the cache of which page links
//! to which. Before schema 1 these lived in the index (`plugins`,
//! `allowedHosts`, `pageLinks`), where they would sync to every writer: a
//! peer could then grant itself hosts on every device.

use rusqlite::params;
use serde_json::Value;

use crate::store::Store;

/// The kind of a device grant: an installed plugin, keyed by spec.
pub(crate) const PLUGIN: &str = "plugin";
/// The kind of a device grant: an allowed host, keyed by host name.
pub(crate) const HOST: &str = "host";

/// Workspace `workspace`'s grants of `kind` on this device, by key, as JSON.
#[expect(
    clippy::let_and_return,
    reason = "the statement must go before the connection guard"
)]
pub(crate) fn grants(store: &Store, workspace: &str, kind: &str) -> Result<Vec<(String, Value)>, String> {
    let conn = store.conn();
    let mut stmt = conn
        .prepare_cached("SELECT key, value FROM device_grants WHERE workspace = ?1 AND kind = ?2 ORDER BY key")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![workspace, kind], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|e| e.to_string())?
        .map(|row| {
            let (key, value) = row.map_err(|e| e.to_string())?;
            Ok((key, serde_json::from_str(&value).unwrap_or(Value::Null)))
        })
        .collect::<Result<Vec<_>, String>>();
    rows
}

/// Grants `key` of `kind` in workspace `workspace` on this device, with
/// `value`; one granted before is replaced.
pub(crate) fn grant(store: &Store, workspace: &str, kind: &str, key: &str, value: &Value) -> Result<(), String> {
    store
        .conn()
        .execute(
            "INSERT INTO device_grants (workspace, kind, key, value) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (workspace, kind, key) DO UPDATE SET value = excluded.value",
            params![workspace, kind, key, value.to_string()],
        )
        .map(drop)
        .map_err(|e| e.to_string())
}

/// Takes back grant `key` of `kind` in workspace `workspace`.
pub(crate) fn revoke(store: &Store, workspace: &str, kind: &str, key: &str) -> Result<(), String> {
    store
        .conn()
        .execute(
            "DELETE FROM device_grants WHERE workspace = ?1 AND kind = ?2 AND key = ?3",
            params![workspace, kind, key],
        )
        .map(drop)
        .map_err(|e| e.to_string())
}

/// The pages each page of workspace `workspace` links to, as last indexed
/// on this device.
#[expect(
    clippy::let_and_return,
    reason = "the statement must go before the connection guard"
)]
pub(crate) fn page_links(store: &Store, workspace: &str) -> Result<Vec<(String, Vec<String>)>, String> {
    let conn = store.conn();
    let mut stmt = conn
        .prepare_cached("SELECT page_id, targets FROM page_links WHERE workspace = ?1")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([workspace], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?
        .map(|row| {
            let (page, targets) = row.map_err(|e| e.to_string())?;
            Ok((page, serde_json::from_str(&targets).unwrap_or_default()))
        })
        .collect::<Result<Vec<_>, String>>();
    rows
}

/// Notes that page `page` of workspace `workspace` links to `targets`.
pub(crate) fn set_page_links(store: &Store, workspace: &str, page: &str, targets: &[String]) -> Result<(), String> {
    let targets = serde_json::to_string(targets).map_err(|e| e.to_string())?;
    store
        .conn()
        .execute(
            "INSERT INTO page_links (workspace, page_id, targets) VALUES (?1, ?2, ?3)
             ON CONFLICT (workspace, page_id) DO UPDATE SET targets = excluded.targets",
            params![workspace, page, targets],
        )
        .map(drop)
        .map_err(|e| e.to_string())
}

/// Forgets page `page`'s links (it was deleted, or changed elsewhere and
/// must be read again).
pub(crate) fn forget_page_links(store: &Store, workspace: &str, page: &str) -> Result<(), String> {
    store
        .conn()
        .execute("DELETE FROM page_links WHERE workspace = ?1 AND page_id = ?2", params![workspace, page])
        .map(drop)
        .map_err(|e| e.to_string())
}

/// Forgets everything workspace `workspace` kept on this device (it was
/// deleted).
pub(crate) fn forget_workspace(store: &Store, workspace: &str) -> Result<(), String> {
    let conn = store.conn();
    for sql in [
        "DELETE FROM device_grants WHERE workspace = ?1",
        "DELETE FROM page_links WHERE workspace = ?1",
    ] {
        conn.execute(sql, [workspace]).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn grants_should_be_kept_per_workspace_and_kind() {
        let store = Store::in_memory();
        grant(&store, "w1", HOST, "a.example", &json!(1)).unwrap();
        grant(&store, "w1", HOST, "a.example", &json!(2)).unwrap();
        grant(&store, "w2", HOST, "b.example", &json!(1)).unwrap();
        grant(&store, "w1", PLUGIN, "@x/y:1.0.0", &json!({ "hosts": [] })).unwrap();
        assert_eq!(grants(&store, "w1", HOST).unwrap(), [("a.example".to_owned(), json!(2))]);
        revoke(&store, "w1", HOST, "a.example").unwrap();
        assert!(grants(&store, "w1", HOST).unwrap().is_empty());
        assert_eq!(grants(&store, "w1", PLUGIN).unwrap().len(), 1);
        forget_workspace(&store, "w1").unwrap();
        assert!(grants(&store, "w1", PLUGIN).unwrap().is_empty());
        assert_eq!(grants(&store, "w2", HOST).unwrap().len(), 1, "another workspace's stay");
    }

    #[test]
    fn page_links_should_be_replaced_and_forgotten_per_page() {
        let store = Store::in_memory();
        set_page_links(&store, "w", "p", &["q".to_owned()]).unwrap();
        set_page_links(&store, "w", "p", &["r".to_owned()]).unwrap();
        set_page_links(&store, "w", "q", &[]).unwrap();
        let mut links = page_links(&store, "w").unwrap();
        links.sort();
        assert_eq!(links, [("p".to_owned(), vec!["r".to_owned()]), ("q".to_owned(), vec![])]);
        forget_page_links(&store, "w", "p").unwrap();
        assert_eq!(page_links(&store, "w").unwrap().len(), 1);
    }
}
