//! The workspaces on this device, as main's `WorkspaceRegistry` keeps them:
//! the document `mycel-workspaces`, whose map `workspaces` holds one entry
//! per workspace by id. A workspace's documents are named with its prefix
//! (`""` for the first, `mycel-ws-<id>-` for the others); which one is open
//! is remembered in the data folder's `workspace` file (main's
//! `localStorage` choice).

use std::path::Path;

use nsh_core::prelude::*;
use serde_json::{Value, json};
use yrs::{Doc, Map as _, ReadTxn as _, Transact as _};

use crate::store::Store;
use crate::ydoc;

const REGISTRY: &str = "mycel-workspaces";
const ENTRIES: &str = "workspaces";
/// The name the first workspace gets (main's `FIRST_WORKSPACE_NAME`).
const FIRST_NAME: &str = "Personal";
/// The file in the data folder naming the workspace to open.
const CHOSEN: &str = "workspace";

/// A workspace on this device (the store's `WorkspaceEntry`).
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct WorkspaceEntry {
    pub id: String,
    pub name: String,
    /// What its storage names start with: `""` for the first workspace.
    pub prefix: String,
    /// Milliseconds since the epoch.
    pub created_at: f64,
}

impl WorkspaceEntry {
    /// The first workspace, made at `created_at`: the data that was there
    /// before there were several.
    pub(crate) fn first(created_at: f64) -> Self {
        Self {
            id: String::new(),
            name: FIRST_NAME.to_owned(),
            prefix: String::new(),
            created_at,
        }
    }

    fn of(value: &Value) -> Option<Self> {
        Some(Self {
            id: value.get("id")?.as_str()?.to_owned(),
            name: value.get("name")?.as_str()?.to_owned(),
            prefix: value.get("prefix")?.as_str()?.to_owned(),
            created_at: value.get("createdAt").and_then(Value::as_f64).unwrap_or(0.0),
        })
    }

    fn json(&self) -> Value {
        json!({ "id": self.id, "name": self.name, "prefix": self.prefix, "createdAt": self.created_at })
    }
}

/// A workspace's settings, kept in its index's `settings` map.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct WorkspaceSettings {
    /// `"template"` follows the page's template (body font, headings),
    /// `"mycel"` always uses Mycel's look.
    pub editor_look: String,
}

/// Milliseconds since the epoch, as a JS number.
fn now() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0.0, |d| d.as_secs_f64() * 1000.0)
        .floor()
}

/// Every workspace in `store`, the first one first, then oldest first (main's
/// `list`). An empty registry gets its first entry, saved.
fn list(store: &Store) -> Result<Vec<WorkspaceEntry>, String> {
    let doc = store.load(REGISTRY)?;
    let mut all = entries(&doc);
    if all.is_empty() {
        let mut first = WorkspaceEntry::first(now());
        first.id = crate::workspace::new_id()?;
        change(store, &doc, |entries, txn| {
            entries.insert(txn, first.id.as_str(), ydoc::json_to_any(&first.json()));
        })?;
        all.push(first);
    }
    all.sort_by(|a, b| {
        (!a.prefix.is_empty())
            .cmp(&!b.prefix.is_empty())
            .then_with(|| a.created_at.total_cmp(&b.created_at))
            .then_with(|| a.id.cmp(&b.id))
    });
    Ok(all)
}

fn entries(doc: &Doc) -> Vec<WorkspaceEntry> {
    let txn = doc.transact();
    txn.get_map(ENTRIES)
        .map(|map| {
            map.iter(&txn)
                .filter_map(|(_, value)| match value {
                    yrs::Out::Any(any) => WorkspaceEntry::of(&ydoc::any_to_json(&any)),
                    _ => None,
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Runs `edit` on the registry's entries and saves what it changed.
fn change(store: &Store, doc: &Doc, edit: impl FnOnce(&yrs::MapRef, &mut yrs::TransactionMut<'_>)) -> Result<(), String> {
    let before = doc.transact().state_vector();
    {
        let entries = doc.get_or_insert_map(ENTRIES);
        let mut txn = doc.transact_mut();
        edit(&entries, &mut txn);
    }
    let update = doc.transact().encode_diff_v1(&before);
    // An empty update is two bytes (no structs, no deletions).
    if update.len() > 2 {
        store.append(REGISTRY, &update)?;
    }
    Ok(())
}

/// The workspace to open from `store`: the one named in `data_dir`'s choice,
/// or the first.
pub(crate) fn chosen(store: &Store, data_dir: &Path) -> Result<WorkspaceEntry, String> {
    let all = list(store)?;
    let id = std::fs::read_to_string(data_dir.join(CHOSEN)).unwrap_or_default();
    let id = id.trim();
    all.iter()
        .find(|entry| entry.id == id)
        .or_else(|| all.first())
        .cloned()
        .ok_or_else(|| "no workspace".to_owned())
}

/// Remembers workspace `id` as the one to open from now on.
fn choose(dir: &Path, id: &str) -> Result<(), String> {
    std::fs::write(dir.join(CHOSEN), id).map_err(|e| format!("{}: {e}", dir.join(CHOSEN).display()))
}

/// Renames workspace `id` in `store`; an empty name is ignored (main's
/// `rename`).
fn rename(store: &Store, id: &str, name: &str) -> Result<(), String> {
    let name = name.trim();
    let doc = store.load(REGISTRY)?;
    let Some(mut entry) = entries(&doc).into_iter().find(|entry| entry.id == id) else {
        return Err(format!("no workspace {id}"));
    };
    if name.is_empty() || entry.name == name {
        return Ok(());
    }
    name.clone_into(&mut entry.name);
    change(store, &doc, |entries, txn| {
        entries.insert(txn, id, ydoc::json_to_any(&entry.json()));
    })
}

/// Adds an empty workspace named `name` to `store` (main's `create`).
fn create(store: &Store, name: &str) -> Result<WorkspaceEntry, String> {
    list(store)?;
    let id = crate::workspace::new_id()?;
    let name = name.trim();
    let entry = WorkspaceEntry {
        prefix: format!("mycel-ws-{id}-"),
        name: if name.is_empty() { "Untitled workspace".to_owned() } else { name.to_owned() },
        id,
        created_at: now(),
    };
    let doc = store.load(REGISTRY)?;
    change(store, &doc, |entries, txn| {
        entries.insert(txn, entry.id.as_str(), ydoc::json_to_any(&entry.json()));
    })?;
    Ok(entry)
}

/// Takes workspace `id` off `store`'s list, unless it is `open` or the last
/// one, and erases its data; returns the entry removed.
fn delete(store: &Store, open: &str, id: &str) -> Result<WorkspaceEntry, String> {
    if id == open {
        return Err("the open workspace can't be deleted; switch to another first".to_owned());
    }
    let all = list(store)?;
    let Some(doomed) = all.iter().find(|entry| entry.id == id).cloned() else {
        return Err(format!("no workspace {id}"));
    };
    if all.len() < 2 {
        return Err("the last workspace can't be deleted".to_owned());
    }
    // Off the list first: if erasing stops halfway, what's left is
    // unreachable, not half a workspace (as main does).
    let doc = store.load(REGISTRY)?;
    change(store, &doc, |entries, txn| {
        entries.remove(txn, id);
    })?;
    crate::workspace::erase(store, &doomed.prefix)?;
    Ok(doomed)
}

/// The settings in index `index` (main's `settings`).
fn settings(index: &Doc) -> WorkspaceSettings {
    let txn = index.transact();
    let look = txn
        .get_map("settings")
        .and_then(|map| map.get(&txn, "editorLook"))
        .and_then(|value| value.cast::<String>().ok());
    WorkspaceSettings {
        editor_look: if look.as_deref() == Some("mycel") { "mycel" } else { "template" }.to_owned(),
    }
}

/// Writes `settings` into index `index`, each one only when it changed.
fn set_settings(index: &Doc, settings: &WorkspaceSettings) -> Result<(), String> {
    let look = match settings.editor_look.as_str() {
        look @ ("template" | "mycel") => look,
        other => return Err(format!("no editor look `{other}`")),
    };
    if self::settings(index).editor_look == look {
        return Ok(());
    }
    let map = index.get_or_insert_map("settings");
    map.insert(&mut index.transact_mut(), "editorLook", look);
    Ok(())
}

/// Runs `work` off the calling thread: it reads and writes the database.
async fn off_thread<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    blocking(work).await.map_err(|e| e.to_string())?
}

/// The workspaces on this device: list, make, rename, switch, delete, and the
/// open one's settings.
#[module]
pub struct Workspaces;

#[module]
impl Workspaces {
    /// Every workspace on this device, the first one first, then oldest first.
    pub async fn list(sys: System) -> Result<Vec<WorkspaceEntry>, String> {
        let workspace = crate::workspace::handle(&sys)?;
        off_thread(move || crate::workspace::with_open(&workspace, |store, _, _| list(store))).await
    }

    /// The workspace open now.
    pub async fn current(sys: System) -> Result<WorkspaceEntry, String> {
        let workspace = crate::workspace::handle(&sys)?;
        off_thread(move || crate::workspace::with_open(&workspace, |_, entry, _| Ok(entry.clone()))).await
    }

    /// Makes a workspace named `name` (it isn't opened).
    pub async fn create(name: String, sys: System) -> Result<WorkspaceEntry, String> {
        let workspace = crate::workspace::handle(&sys)?;
        off_thread(move || crate::workspace::with_open(&workspace, |store, _, _| create(store, &name))).await
    }

    /// Renames workspace `id`; an empty name is ignored.
    pub async fn rename(id: String, name: String, sys: System) -> Result<(), String> {
        let workspace = crate::workspace::handle(&sys)?;
        off_thread(move || crate::workspace::with_open(&workspace, |store, _, _| rename(store, &id, &name))).await
    }

    /// Closes the open workspace and opens workspace `id`, from now on too.
    pub async fn switch_to(id: String, sys: System) -> Result<(), String> {
        let workspace = crate::workspace::handle(&sys)?;
        let dir = sys.data_dir.clone().ok_or("this app has no data folder")?;
        off_thread(move || {
            let entry = crate::workspace::with_open(&workspace, |store, open, _| {
                list(store)?
                    .into_iter()
                    .find(|entry| entry.id == id)
                    .map(|entry| (entry.id != open.id).then_some(entry))
                    .ok_or_else(|| format!("no workspace {id}"))
            })?;
            let Some(entry) = entry else {
                return Ok(());
            };
            choose(&dir, &entry.id)?;
            crate::workspace::reopen(&dir, entry)
        })
        .await
    }

    /// Deletes workspace `id`, its pages and the assets no other workspace
    /// uses; refused for the open one and the last one.
    pub async fn delete(id: String, sys: System) -> Result<(), String> {
        let workspace = crate::workspace::handle(&sys)?;
        off_thread(move || crate::workspace::with_open(&workspace, |store, open, _| delete(store, &open.id, &id).map(drop))).await
    }

    /// The open workspace's settings.
    pub async fn settings(sys: System) -> Result<WorkspaceSettings, String> {
        let workspace = crate::workspace::handle(&sys)?;
        off_thread(move || crate::workspace::with_open(&workspace, |_, _, index| Ok(settings(index)))).await
    }

    /// Changes the open workspace's settings.
    pub async fn set_settings(settings: WorkspaceSettings, sys: System) -> Result<(), String> {
        let workspace = crate::workspace::handle(&sys)?;
        off_thread(move || crate::workspace::with_open(&workspace, |_, _, index| set_settings(index, &settings))).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_registry_should_get_the_first_workspace_with_no_prefix() {
        let store = Store::in_memory();
        let all = list(&store).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!((all[0].name.as_str(), all[0].prefix.as_str()), ("Personal", ""));
        assert_eq!(list(&store).unwrap(), all, "made once, then read back");
    }

    #[test]
    fn workspaces_should_list_the_first_one_first_then_oldest_first() {
        let store = Store::in_memory();
        let b = create(&store, " Work ").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(2));
        create(&store, "").unwrap();
        let names: Vec<String> = list(&store).unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, ["Personal", "Work", "Untitled workspace"]);
        assert_eq!(b.prefix, format!("mycel-ws-{}-", b.id));
    }

    #[test]
    fn a_rename_should_trim_and_ignore_an_empty_name() {
        let store = Store::in_memory();
        let work = create(&store, "Work").unwrap();
        rename(&store, &work.id, "  Job ").unwrap();
        rename(&store, &work.id, "   ").unwrap();
        assert_eq!(list(&store).unwrap()[1].name, "Job");
    }

    #[test]
    fn delete_should_refuse_the_open_and_the_last_workspace() {
        let store = Store::in_memory();
        let first = list(&store).unwrap().remove(0);
        assert!(delete(&store, &first.id, &first.id).is_err());
        assert!(delete(&store, "other", &first.id).is_err(), "the last one");
        let work = create(&store, "Work").unwrap();
        assert!(delete(&store, &first.id, &work.id).is_ok());
        assert_eq!(list(&store).unwrap(), [first]);
    }

    #[test]
    fn delete_should_erase_the_workspace_s_pages_index_and_only_its_assets() {
        let store = Store::in_memory();
        let first = list(&store).unwrap().remove(0);
        let work = create(&store, "Work").unwrap();
        let shared = store.put_asset(b"shared").unwrap();
        let only_work = store.put_asset(b"only work").unwrap();
        let unused = store.put_asset(b"unused").unwrap();
        let page = |prefix: &str, id: &str, assets: &[&str]| {
            let index = ydoc::new_doc();
            crate::workspace::tree::create(&index, id, "P", None, "page", 1).unwrap();
            let doc = ydoc::new_doc();
            let files = doc.get_or_insert_map("files");
            for key in assets {
                files.insert(&mut doc.transact_mut(), *key, format!("asset:{key}"));
            }
            for (name, doc) in [(format!("{prefix}mycel-index"), &index), (format!("{prefix}mycel-page-{id}"), &doc)] {
                let update = doc.transact().encode_state_as_update_v1(&yrs::StateVector::default());
                store.append(&name, &update).unwrap();
            }
        };
        page("", "p1", &[&shared]);
        page(&work.prefix, "p2", &[&shared, &only_work]);
        delete(&store, &first.id, &work.id).unwrap();
        let names = store.names().unwrap();
        assert!(names.iter().all(|name| !name.starts_with(&work.prefix)), "{names:?}");
        let mut kept = vec![shared, unused];
        kept.sort();
        assert_eq!(store.asset_keys().unwrap(), kept, "only the deleted one's own assets go");
    }

    #[test]
    fn settings_should_default_to_the_template_look_and_keep_a_change() {
        let index = ydoc::new_doc();
        assert_eq!(settings(&index).editor_look, "template");
        set_settings(&index, &WorkspaceSettings { editor_look: "mycel".to_owned() }).unwrap();
        assert_eq!(settings(&index).editor_look, "mycel");
        assert!(set_settings(&index, &WorkspaceSettings { editor_look: "dark".to_owned() }).is_err());
    }

    #[test]
    fn the_choice_should_open_the_workspace_it_names_or_else_the_first() {
        let store = Store::in_memory();
        let dir = std::env::temp_dir().join(format!("mycel-workspaces-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::remove_file(dir.join(CHOSEN)).ok();
        let work = create(&store, "Work").unwrap();
        assert_eq!(chosen(&store, dir.as_path()).unwrap().name, "Personal");
        std::fs::write(dir.as_path().join(CHOSEN), &work.id).unwrap();
        assert_eq!(chosen(&store, dir.as_path()).unwrap(), work);
        std::fs::write(dir.as_path().join(CHOSEN), "gone").unwrap();
        assert_eq!(chosen(&store, dir.as_path()).unwrap().name, "Personal");
        std::fs::remove_dir_all(&dir).ok();
    }
}
