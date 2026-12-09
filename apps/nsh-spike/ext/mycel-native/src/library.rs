//! The workspace's library, as main's store keeps it in the index document
//! (`packages/store` `Workspace`): its font files (`fonts`: asset key →
//! `{ key, fileName, addedAt }`), the plugins the user installed (`plugins`:
//! spec → `{ spec, description, hosts, commands, installedAt }`) and the
//! hosts documents may fetch from besides those (`allowedHosts`: host →
//! when). Every engine gets the fonts, and every compile's `request()`s are
//! checked against the plugins' and the allowed hosts (`settle.rs`).

use std::cell::RefCell;
use std::collections::{BTreeSet, HashSet};
use std::rc::Rc;
use std::sync::{Mutex, MutexGuard, PoisonError};

use nsh_core::prelude::*;
use serde_json::{Value, json};
use yrs::{Doc, Map as _, Out, ReadTxn as _, Transact as _};

use crate::inspect::{PluginCommand, PluginCommandArg};
use crate::store::Store;
use crate::ydoc;

const FONTS: &str = "fonts";
const PLUGINS: &str = "plugins";
const HOSTS: &str = "allowedHosts";

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // Plain lists: a panic elsewhere can't leave them half-updated.
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What the open workspace's library gives the engines.
struct Loaded {
    /// The library's font files, by asset key.
    fonts: Vec<(String, Vec<u8>)>,
    /// The hosts documents may fetch from: the plugins' and the allowed.
    hosts: BTreeSet<String>,
}

static LOADED: Mutex<Loaded> = Mutex::new(Loaded {
    fonts: Vec::new(),
    hosts: BTreeSet::new(),
});

/// Takes in the library of a workspace just opened (`store`, `index`): its
/// fonts reach every engine, made or to be made, and its hosts the checks.
pub(crate) fn load(store: &Store, index: &Doc) -> Result<(), String> {
    let mut fonts = Vec::new();
    for (key, _) in entries(index, FONTS) {
        match store.asset(&key)? {
            Some(bytes) => fonts.push((key, bytes)),
            None => log::warn!("library font {key} has no bytes; left out"),
        }
    }
    let hosts = granted_hosts(index);
    let added: Vec<Vec<u8>> = {
        let mut loaded = lock(&LOADED);
        loaded.hosts = hosts;
        let known: HashSet<String> = loaded.fonts.iter().map(|(key, _)| key.clone()).collect();
        let new: Vec<(String, Vec<u8>)> = fonts.into_iter().filter(|(key, _)| !known.contains(key)).collect();
        loaded.fonts.extend(new.iter().cloned());
        new.into_iter().map(|(_, bytes)| bytes).collect()
    };
    if !added.is_empty() {
        // Off the calling thread: an engine may be compiling, and this runs
        // on the UI's thread when the workspace opens.
        std::thread::spawn(move || {
            for bytes in added {
                crate::each_engine(|engine| {
                    engine.world.add_font(bytes.clone());
                });
            }
        });
    }
    Ok(())
}

/// The library's font files, for a new engine.
pub(crate) fn engine_fonts() -> Vec<Vec<u8>> {
    lock(&LOADED).fonts.iter().map(|(_, bytes)| bytes.clone()).collect()
}

/// The hosts the open workspace lets documents fetch from (lowercase).
pub(crate) fn granted() -> HashSet<String> {
    lock(&LOADED).hosts.iter().cloned().collect()
}

/// Index map `map`'s entries, as JSON.
fn entries(index: &Doc, map: &str) -> Vec<(String, Value)> {
    let txn = index.transact();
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
}

fn put(index: &Doc, map: &str, key: &str, value: &Value) {
    let entries = index.get_or_insert_map(map);
    entries.insert(&mut index.transact_mut(), key, ydoc::json_to_any(value));
}

fn take(index: &Doc, map: &str, key: &str) {
    let entries = index.get_or_insert_map(map);
    entries.remove(&mut index.transact_mut(), key);
}

/// The installed plugins' hosts and the allowed hosts, lowercase.
fn granted_hosts(index: &Doc) -> BTreeSet<String> {
    let plugins = entries(index, PLUGINS).into_iter().flat_map(|(_, plugin)| {
        plugin["hosts"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_ascii_lowercase)
            .collect::<Vec<_>>()
    });
    let allowed = entries(index, HOSTS).into_iter().map(|(host, _)| host.to_ascii_lowercase());
    plugins.chain(allowed).collect()
}

/// `host` as the allowlist keeps it: lowercase, a bare host name.
fn host_name(host: &str) -> Result<String, String> {
    let host = host.trim().to_ascii_lowercase();
    if host.is_empty() || host.contains(|c: char| c == '/' || c == '@' || c.is_whitespace()) {
        return Err(format!("{host:?} isn't a host name"));
    }
    Ok(host)
}

fn now_millis() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0.0, |d| d.as_secs_f64() * 1000.0)
        .floor()
}

/// A plugin the user installed in the workspace (built-in plugins aren't
/// listed).
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct InstalledPlugin {
    pub spec: String,
    pub description: Option<String>,
    /// Hosts the user granted it at install time (its `permissions.http`).
    pub hosts: Vec<String>,
    pub commands: Vec<PluginCommand>,
    /// Milliseconds since the epoch.
    pub installed_at: f64,
}

/// Index entry `value` (main's `InstalledPlugin`) read back.
fn plugin_of(value: &Value) -> InstalledPlugin {
    let text = |v: &Value| v.as_str().map(str::to_owned);
    let commands = value["commands"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|command| PluginCommand {
            name: text(&command["name"]).unwrap_or_default(),
            label: text(&command["label"]).unwrap_or_default(),
            description: text(&command["description"]),
            call: text(&command["call"]).unwrap_or_default(),
            args: command["args"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|arg| PluginCommandArg {
                    name: text(&arg["name"]).unwrap_or_default(),
                    // Main's store calls it `type`.
                    kind: text(&arg["type"]).unwrap_or_default(),
                    positional: arg["positional"].as_bool().unwrap_or(false),
                    placeholder: text(&arg["placeholder"]),
                })
                .collect(),
        })
        .collect();
    InstalledPlugin {
        spec: text(&value["spec"]).unwrap_or_default(),
        description: text(&value["description"]),
        hosts: value["hosts"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(text)
            .collect(),
        commands,
        installed_at: value["installedAt"].as_f64().unwrap_or(0.0),
    }
}

/// `plugin` as main's store keeps it.
fn plugin_entry(plugin: &InstalledPlugin) -> Value {
    let commands: Vec<Value> = plugin
        .commands
        .iter()
        .map(|command| {
            let args: Vec<Value> = command
                .args
                .iter()
                .map(|arg| {
                    json!({
                        "name": arg.name,
                        "type": arg.kind,
                        "positional": arg.positional,
                        "placeholder": arg.placeholder,
                    })
                })
                .collect();
            json!({
                "name": command.name,
                "label": command.label,
                "description": command.description,
                "call": command.call,
                "args": args,
            })
        })
        .collect();
    json!({
        "spec": plugin.spec,
        "description": plugin.description,
        "hosts": plugin.hosts,
        "commands": commands,
        "installedAt": plugin.installed_at,
    })
}

/// A font file in the workspace's library, loaded for every page.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct LibraryFont {
    /// Asset key of the font file.
    pub key: String,
    /// The file name it was added as, e.g. `Aptos-Bold.ttf`.
    pub file_name: String,
    /// The families it holds (lowercase), as Typst names them.
    pub families: Vec<String>,
    /// Milliseconds since the epoch.
    pub added_at: f64,
}

/// The families of font file `data` (lowercase, each once); empty when
/// Typst can't read it.
fn families(data: &[u8]) -> Vec<String> {
    let mut families: Vec<String> = typst_library::text::Font::iter(typst_library::foundations::Bytes::new(data.to_vec()))
        .map(|font| font.info().family.to_lowercase())
        .collect();
    families.sort();
    families.dedup();
    families
}

/// The senders of the library's listeners ([`Library::on`]).
fn listeners() -> &'static Mutex<Vec<tokio::sync::mpsc::UnboundedSender<()>>> {
    static LISTENERS: Mutex<Vec<tokio::sync::mpsc::UnboundedSender<()>>> = Mutex::new(Vec::new());
    &LISTENERS
}

/// Tells the listeners the library changed.
fn changed() {
    lock(listeners()).retain(|listener| listener.send(()).is_ok());
}

/// Runs `f` on the open workspace's store and index, saving what it
/// changed, then takes in the granted hosts again and tells the listeners.
async fn change<T: Send + 'static>(
    sys: &System,
    f: impl FnOnce(&Store, &Doc) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let workspace = crate::workspace::handle(sys)?;
    let result = blocking(move || {
        crate::workspace::with_index(&workspace, |store, index| {
            let result = f(store, index)?;
            lock(&LOADED).hosts = granted_hosts(index);
            Ok(result)
        })
    })
    .await
    .map_err(|e| e.to_string())??;
    changed();
    Ok(result)
}

/// Runs `f` on the open workspace's store and index, changing nothing.
async fn read<T: Send + 'static>(
    sys: &System,
    f: impl FnOnce(&Store, &Doc) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let workspace = crate::workspace::handle(sys)?;
    blocking(move || crate::workspace::with_index(&workspace, f))
        .await
        .map_err(|e| e.to_string())?
}

/// The workspace's library: fonts, installed plugins and allowed hosts.
#[module]
pub struct Library;

#[module]
impl Library {
    /// The plugins installed in the workspace, by spec.
    pub async fn plugins(sys: System) -> Result<Vec<InstalledPlugin>, String> {
        read(&sys, |_, index| {
            let mut plugins: Vec<InstalledPlugin> =
                entries(index, PLUGINS).iter().map(|(_, v)| plugin_of(v)).collect();
            plugins.sort_by(|a, b| a.spec.cmp(&b.spec));
            Ok(plugins)
        })
        .await
    }

    /// Installs plugin `spec` (a Typst package with a `[tool.mycel]`
    /// manifest), granting the hosts its manifest names; one installed
    /// before under that spec is replaced. The manifest is read here, never
    /// taken from the caller, so the hosts are the package's own.
    pub async fn install_plugin(spec: String, sys: System) -> Result<InstalledPlugin, String> {
        let manifest = crate::Typst::plugin_manifest(spec).await?;
        let plugin = InstalledPlugin {
            spec: manifest.spec,
            description: manifest.description,
            hosts: manifest.http.iter().map(|h| h.to_ascii_lowercase()).collect(),
            commands: manifest.commands,
            installed_at: now_millis(),
        };
        let entry = plugin_entry(&plugin);
        let spec = plugin.spec.clone();
        change(&sys, move |_, index| {
            put(index, PLUGINS, &spec, &entry);
            Ok(())
        })
        .await?;
        Ok(plugin)
    }

    /// Uninstalls plugin `spec`; the hosts it was granted go with it.
    pub async fn remove_plugin(spec: String, sys: System) -> Result<(), String> {
        change(&sys, move |_, index| {
            take(index, PLUGINS, &spec);
            Ok(())
        })
        .await
    }

    /// The hosts the user allowed documents to fetch from (not the
    /// plugins'), sorted.
    pub async fn allowed_hosts(sys: System) -> Result<Vec<String>, String> {
        read(&sys, |_, index| {
            let mut hosts: Vec<String> = entries(index, HOSTS).into_iter().map(|(h, _)| h).collect();
            hosts.sort();
            Ok(hosts)
        })
        .await
    }

    /// Lets documents in the workspace fetch from `host`.
    pub async fn allow_host(host: String, sys: System) -> Result<(), String> {
        let host = host_name(&host)?;
        change(&sys, move |_, index| {
            put(index, HOSTS, &host, &json!(now_millis()));
            Ok(())
        })
        .await
    }

    /// Takes `host` off the allowed hosts.
    pub async fn forget_host(host: String, sys: System) -> Result<(), String> {
        let host = host_name(&host)?;
        change(&sys, move |_, index| {
            take(index, HOSTS, &host);
            Ok(())
        })
        .await
    }

    /// The library's fonts, by file name.
    pub async fn fonts(sys: System) -> Result<Vec<LibraryFont>, String> {
        read(&sys, |store, index| {
            let mut fonts = Vec::new();
            for (key, entry) in entries(index, FONTS) {
                let families = store.asset(&key)?.as_deref().map(families).unwrap_or_default();
                fonts.push(LibraryFont {
                    file_name: entry["fileName"].as_str().unwrap_or_default().to_owned(),
                    added_at: entry["addedAt"].as_f64().unwrap_or(0.0),
                    key,
                    families,
                });
            }
            fonts.sort_by(|a, b| a.file_name.cmp(&b.file_name));
            Ok(fonts)
        })
        .await
    }

    /// Adds font file `file_name` (`data`: a `.ttf`, `.otf`, `.ttc` or
    /// `.otc`) to the library and to every engine; a font already there
    /// keeps its first name. Rejects when Typst can't read it.
    pub async fn add_font(file_name: String, data: Vec<u8>, sys: System) -> Result<LibraryFont, String> {
        let found = families(&data);
        if found.is_empty() {
            return Err(format!("{file_name} isn't a font file Typst can read"));
        }
        let (font, bytes) = change(&sys, move |store, index| {
            let key = store.put_asset(&data)?;
            let known = entries(index, FONTS).into_iter().find(|(k, _)| *k == key);
            let entry = match known {
                Some((_, entry)) => entry,
                None => {
                    let entry = json!({ "key": key, "fileName": file_name, "addedAt": now_millis() });
                    put(index, FONTS, &key, &entry);
                    entry
                }
            };
            let font = LibraryFont {
                file_name: entry["fileName"].as_str().unwrap_or_default().to_owned(),
                added_at: entry["addedAt"].as_f64().unwrap_or(0.0),
                key,
                families: found,
            };
            Ok((font, data))
        })
        .await?;
        let new = {
            let mut loaded = lock(&LOADED);
            let new = !loaded.fonts.iter().any(|(key, _)| *key == font.key);
            if new {
                loaded.fonts.push((font.key.clone(), bytes.clone()));
            }
            new
        };
        if new {
            // Off the engine thread: an engine may be compiling.
            blocking(move || {
                crate::each_engine(|engine| {
                    engine.world.add_font(bytes.clone());
                });
            })
            .await
            .map_err(|e| e.to_string())?;
        }
        Ok(font)
    }

    /// Takes font `key` out of the library; engines keep it until the app
    /// restarts (Typst can't unload a font).
    pub async fn remove_font(key: String, sys: System) -> Result<(), String> {
        change(&sys, move |_, index| {
            take(index, FONTS, &key);
            Ok(())
        })
        .await?;
        Ok(())
    }

    /// Calls `listener` after every change to the library, the installed
    /// plugins or the allowed hosts (`change`, the one event), until the
    /// returned function is called or what called `on` goes.
    pub fn on(event: String, listener: Callback<()>, cx: CallCx<'_>) -> Result<Stop, String> {
        if event != "change" {
            return Err(format!("no Library event `{event}`"));
        }
        let (sender, mut receiver) = tokio::sync::mpsc::unbounded_channel::<()>();
        lock(listeners()).push(sender);
        let held = Rc::new(RefCell::new(Some(listener)));
        let listening = Rc::clone(&held);
        cx.start(async move {
            while receiver.recv().await.is_some() {
                while receiver.try_recv().is_ok() {}
                let Some(listener) = listening.borrow().clone() else {
                    return;
                };
                listener.post(());
            }
        });
        Ok(Stop::new(move || drop(held.take())))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn granted_hosts_should_join_the_plugins_and_the_allowed_lowercase() {
        let index = ydoc::new_doc();
        put(&index, PLUGINS, "@preview/a:1.0.0", &json!({ "spec": "@preview/a:1.0.0", "hosts": ["API.example.com"] }));
        put(&index, HOSTS, "data.example.org", &json!(1));
        let mut hosts: Vec<String> = granted_hosts(&index).into_iter().collect();
        hosts.sort();
        assert_eq!(hosts, ["api.example.com", "data.example.org"]);
        take(&index, PLUGINS, "@preview/a:1.0.0");
        assert_eq!(granted_hosts(&index).len(), 1);
    }

    #[test]
    fn a_plugin_should_read_back_as_main_stores_it() {
        let plugin = InstalledPlugin {
            spec: "@mycel/card:0.1.0".into(),
            description: Some("Cards".into()),
            hosts: vec!["api.github.com".into()],
            commands: vec![PluginCommand {
                name: "card".into(),
                label: "Card".into(),
                description: None,
                call: "card".into(),
                args: vec![PluginCommandArg {
                    name: "repo".into(),
                    kind: "string".into(),
                    positional: true,
                    placeholder: Some("owner/repo".into()),
                }],
            }],
            installed_at: 5.0,
        };
        let entry = plugin_entry(&plugin);
        assert_eq!(entry["commands"][0]["args"][0]["type"], "string");
        assert_eq!(plugin_of(&entry), plugin);
    }

    #[test]
    fn a_host_should_be_a_bare_lowercase_name() {
        assert_eq!(host_name(" API.Example.com ").unwrap(), "api.example.com");
        assert!(host_name("https://x.com/").is_err());
        assert!(host_name("").is_err());
    }

    #[test]
    fn bytes_that_are_no_font_should_have_no_families() {
        assert!(families(b"not a font").is_empty());
    }
}
