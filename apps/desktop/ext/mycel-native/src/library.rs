//! The workspace's library, as main's store keeps it in the index document
//! (`packages/store` `Workspace`): its Typst packages (`library`: spec →
//! `{ spec, name, version, description, archive, thumbnail, isTemplate,
//! addedAt }`, the archive and thumbnail as asset keys), which any engine
//! loads as `@local/name:version` when a document imports one (`settle.rs`);
//! its font files (`fonts`: asset key →
//! `{ key, fileName, addedAt }`). The plugins the user installed (spec →
//! `{ spec, description, hosts, commands, installedAt }`) and the hosts
//! documents may fetch from besides those (host → when) are grants of this
//! device (`device.rs`), never in the shared index: a plugin's hosts are a
//! permission, and another writer mustn't grant them here. Every engine gets
//! the fonts, and every compile's `request()`s are checked against the
//! plugins' and the allowed hosts (`settle.rs`).

use std::cell::RefCell;
use std::collections::{BTreeSet, HashSet};
use std::rc::Rc;
use std::sync::{Mutex, MutexGuard, PoisonError};

use nsh_core::file_dialog::OpenDialog;
use nsh_core::prelude::*;
use serde_json::{Value, json};
use yrs::{Doc, Map as _, Out, ReadTxn as _, Transact as _};

use crate::inspect::{PluginCommand, PluginCommandArg};
use crate::store::Store;
use crate::ydoc;

const PACKAGES: &str = "library";
const FONTS: &str = "fonts";
use crate::device::{HOST, PLUGIN};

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

/// Takes in the library of workspace `workspace` just opened (`store`,
/// `index`): its fonts reach every engine, made or to be made, and its hosts
/// the checks.
pub(crate) fn load(store: &Store, workspace: &str, index: &Doc) -> Result<(), String> {
    let added = take_in(store, workspace, index)?;
    if !added.is_empty() {
        // Off the calling thread: an engine may be compiling, and this runs
        // on the UI's thread when the workspace opens.
        std::thread::spawn(move || add_to_engines(&added));
    }
    Ok(())
}

/// [`load`] again, for an index another device changed: fonts it added
/// (or whose bytes just arrived) reach the engines, and then the listeners
/// are told, so what they compile again finds them.
///
/// # Errors
///
/// When the store can't be read.
pub(crate) fn reload(store: &Store, workspace: &str, index: &Doc) -> Result<(), String> {
    let added = take_in(store, workspace, index)?;
    if added.is_empty() {
        changed();
    } else {
        // Off the calling thread, which holds the open workspace: an engine
        // may be compiling.
        std::thread::spawn(move || {
            add_to_engines(&added);
            changed();
        });
    }
    Ok(())
}

/// Takes the library's hosts and the fonts not loaded yet into [`LOADED`];
/// returns those fonts' bytes, for the engines.
fn take_in(store: &Store, workspace: &str, index: &Doc) -> Result<Vec<Vec<u8>>, String> {
    let known: HashSet<String> = lock(&LOADED).fonts.iter().map(|(key, _)| key.clone()).collect();
    let mut fonts = Vec::new();
    for (key, _) in entries(index, FONTS) {
        if known.contains(&key) {
            continue;
        }
        match store.asset(&key)? {
            Some(bytes) => fonts.push((key, bytes)),
            // Expected while another device's font is still syncing: the
            // index comes before the bytes.
            None => log::info!("library font {key} has no bytes yet; left out"),
        }
    }
    let hosts = granted_hosts(store, workspace)?;
    let mut loaded = lock(&LOADED);
    loaded.hosts = hosts;
    // Checked again under the lock: `add_font` may have loaded one meanwhile.
    fonts.retain(|(key, _)| !loaded.fonts.iter().any(|(known, _)| known == key));
    loaded.fonts.extend(fonts.iter().cloned());
    Ok(fonts.into_iter().map(|(_, bytes)| bytes).collect())
}

/// Adds font files `fonts` to every engine made.
fn add_to_engines(fonts: &[Vec<u8>]) {
    for bytes in fonts {
        crate::each_engine(|engine| {
            engine.world.add_font(bytes.clone());
        });
    }
}

/// Forgets the library of the workspace closed: a new engine gets only the
/// next one's fonts. Returns whether it had fonts, which the engines made
/// already hold (Typst can't unload a font).
pub(crate) fn forget() -> bool {
    let mut loaded = lock(&LOADED);
    let had_fonts = !loaded.fonts.is_empty();
    loaded.fonts.clear();
    loaded.hosts.clear();
    had_fonts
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

/// The hosts workspace `workspace` lets documents fetch from on this device:
/// its installed plugins' hosts and the allowed hosts, lowercase. Only this
/// device's grants count, never anything in the shared index.
fn granted_hosts(store: &Store, workspace: &str) -> Result<BTreeSet<String>, String> {
    let plugins = crate::device::grants(store, workspace, PLUGIN)?.into_iter().flat_map(|(_, plugin)| {
        plugin["hosts"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_ascii_lowercase)
            .collect::<Vec<_>>()
    });
    let allowed = crate::device::grants(store, workspace, HOST)?
        .into_iter()
        .map(|(host, _)| host.to_ascii_lowercase());
    Ok(plugins.chain(allowed).collect())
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
    change_device(sys, move |store, _, index| f(store, index)).await
}

/// [`change`], `f` also given the open workspace's id, for its grants on
/// this device.
async fn change_device<T: Send + 'static>(
    sys: &System,
    f: impl FnOnce(&Store, &str, &Doc) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let workspace = crate::workspace::handle(sys)?;
    let result = blocking(move || {
        crate::workspace::with_open(&workspace, |store, entry, index| {
            let result = f(store, &entry.id, index)?;
            lock(&LOADED).hosts = granted_hosts(store, &entry.id)?;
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

/// Runs `f` on the store with the open workspace's id, changing nothing.
async fn read_device<T: Send + 'static>(
    sys: &System,
    f: impl FnOnce(&Store, &str) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let workspace = crate::workspace::handle(sys)?;
    blocking(move || crate::workspace::with_open(&workspace, |store, entry, _| f(store, &entry.id)))
        .await
        .map_err(|e| e.to_string())?
}

/// A Typst Universe package kept on disk, so it survives a restart.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct CachedPackage {
    /// `@preview/x:1.0.0`.
    pub spec: String,
    /// Its archive's size in bytes.
    pub size: f64,
}

/// A Typst package in the workspace's library, usable as
/// `@local/name:version` in every page.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct LibraryPackage {
    /// `@local/name:version`.
    pub spec: String,
    pub name: String,
    pub version: String,
    pub description: String,
    /// The template thumbnail as a PNG `data:` URI, if the package has one.
    pub thumbnail: Option<String>,
    /// Whether it has a `[template]` section, so a page can start from it.
    pub is_template: bool,
    /// Milliseconds since the epoch.
    pub added_at: f64,
}

/// Index entry `value` (main's `LibraryPackage`) read back, its thumbnail
/// drawn from `store`.
fn package_of(store: &Store, value: &Value) -> Result<LibraryPackage, String> {
    let text = |key: &str| value[key].as_str().unwrap_or_default().to_owned();
    let thumbnail = match value["thumbnail"].as_str() {
        Some(key) => store.asset(key)?.as_deref().and_then(crate::package::png_data_uri),
        None => None,
    };
    Ok(LibraryPackage {
        spec: text("spec"),
        name: text("name"),
        version: text("version"),
        description: text("description"),
        thumbnail,
        is_template: value["isTemplate"].as_bool().unwrap_or(false),
        added_at: value["addedAt"].as_f64().unwrap_or(0.0),
    })
}

/// `1.10.0` after `1.9.0`: versions compared part by part as numbers.
fn version_key(version: &str) -> Vec<u64> {
    version.split('.').map(|part| part.parse().unwrap_or(0)).collect()
}

/// Package `spec`'s archive from the open workspace's library; `None` when
/// it has no such package (or no workspace is open).
pub(crate) fn local_archive(spec: &str) -> Result<Option<Vec<u8>>, String> {
    let Some(workspace) = crate::workspace::current() else {
        return Ok(None);
    };
    crate::workspace::with_index(&workspace, |store, index| {
        let entry = entries(index, PACKAGES).into_iter().find(|(key, _)| key == spec);
        match entry.as_ref().and_then(|(_, value)| value["archive"].as_str()) {
            Some(key) => store.asset(key),
            None => Ok(None),
        }
    })
}

/// Stores planned package `planned` in the open workspace's library,
/// replacing one of the same spec, and gives the engines that loaded that
/// spec before the new files.
async fn store_package(sys: &System, planned: crate::package::Planned) -> Result<LibraryPackage, String> {
    let archive = planned.archive.clone();
    let spec = planned.spec.clone();
    let package = change(sys, move |store, index| {
        let archive = store.put_asset(&planned.archive)?;
        let thumbnail = planned.thumbnail.as_deref().map(|bytes| store.put_asset(bytes)).transpose()?;
        let entry = json!({
            "spec": planned.spec,
            "name": planned.name,
            "version": planned.version,
            "description": planned.description,
            "archive": archive,
            "thumbnail": thumbnail,
            "isTemplate": planned.is_template,
            "addedAt": now_millis(),
        });
        put(index, PACKAGES, &planned.spec, &entry);
        package_of(store, &entry)
    })
    .await?;
    // Off the engine thread: an engine may be compiling.
    blocking(move || {
        crate::each_engine(|engine| {
            if engine.world.has_package(&spec)
                && let Err(e) = engine.world.add_package_archive(&spec, &archive)
            {
                log::warn!("package {spec}: {e}");
            }
        });
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(package)
}

/// The workspace's library: fonts, installed plugins and allowed hosts.
#[module]
pub struct Library;

#[module]
impl Library {
    /// The library's packages, by name, then the newest version first.
    pub async fn packages(sys: System) -> Result<Vec<LibraryPackage>, String> {
        read(&sys, |store, index| {
            let mut packages = entries(index, PACKAGES)
                .iter()
                .map(|(_, value)| package_of(store, value))
                .collect::<Result<Vec<_>, String>>()?;
            packages.sort_by(|a, b| {
                a.name
                    .cmp(&b.name)
                    .then_with(|| version_key(&b.version).cmp(&version_key(&a.version)))
            });
            Ok(packages)
        })
        .await
    }

    /// Adds the package in archive `data` (`file_name`: a `.zip` or
    /// `.tar.gz` of a folder with a `typst.toml`) to the library, replacing
    /// one of the same spec; every page can then import it as
    /// `@local/name:version`. Rejects when it isn't a package, saying why.
    pub async fn add_package(file_name: String, data: Vec<u8>, sys: System) -> Result<LibraryPackage, String> {
        let planned = blocking(move || {
            let (files, skipped) = crate::package::unpack(&file_name, &data)?;
            crate::package::plan(files, skipped)
        })
        .await
        .map_err(|e| e.to_string())??;
        store_package(&sys, planned).await
    }

    /// Asks for a folder with the system's dialog and adds the Typst package
    /// in it (a `typst.toml` and its files) as [`Library::add_package`]
    /// adds an archive; `null` when the user cancels.
    pub async fn add_folder(sys: System) -> Result<Option<LibraryPackage>, String> {
        let picked = pick_paths(OpenDialog::folders().button_label("Add package"))
            .await
            .map_err(|e| e.to_string())?;
        let Some(folder) = picked.and_then(|paths| paths.into_iter().next()) else {
            return Ok(None);
        };
        let planned = blocking(move || {
            let (files, skipped) = crate::package::folder(&folder)?;
            crate::package::plan(files, skipped)
        })
        .await
        .map_err(|e| e.to_string())??;
        store_package(&sys, planned).await.map(Some)
    }

    /// Takes package `spec` out of the library (its bytes go with the next
    /// `collect_assets`; engines that loaded it keep it until they close).
    pub async fn remove_package(spec: String, sys: System) -> Result<(), String> {
        change(&sys, move |_, index| {
            take(index, PACKAGES, &spec);
            Ok(())
        })
        .await
    }

    /// The Typst Universe packages kept on disk, by spec.
    pub async fn cached_packages(sys: System) -> Result<Vec<CachedPackage>, String> {
        let dir = sys.data_dir.clone().ok_or("this app has no data folder")?;
        blocking(move || {
            crate::settle::kept(&dir)
                .into_iter()
                .map(|(spec, size)| CachedPackage { spec, size: size as f64 })
                .collect()
        })
        .await
        .map_err(|e| e.to_string())
    }

    /// Deletes the packages kept on disk; they are downloaded again when a
    /// document uses them.
    pub async fn clear_package_cache(sys: System) -> Result<(), String> {
        let dir = sys.data_dir.clone().ok_or("this app has no data folder")?;
        blocking(move || crate::settle::forget_kept(&dir))
            .await
            .map_err(|e| e.to_string())?
    }

    /// The plugins installed in the workspace on this device, by spec.
    pub async fn plugins(sys: System) -> Result<Vec<InstalledPlugin>, String> {
        read_device(&sys, |store, workspace| {
            let mut plugins: Vec<InstalledPlugin> =
                crate::device::grants(store, workspace, PLUGIN)?.iter().map(|(_, v)| plugin_of(v)).collect();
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
        change_device(&sys, move |store, workspace, _| crate::device::grant(store, workspace, PLUGIN, &spec, &entry))
        .await?;
        Ok(plugin)
    }

    /// Uninstalls plugin `spec`; the hosts it was granted go with it.
    pub async fn remove_plugin(spec: String, sys: System) -> Result<(), String> {
        change_device(&sys, move |store, workspace, _| crate::device::revoke(store, workspace, PLUGIN, &spec))
        .await
    }

    /// The hosts the user allowed documents to fetch from (not the
    /// plugins'), sorted.
    pub async fn allowed_hosts(sys: System) -> Result<Vec<String>, String> {
        read_device(&sys, |store, workspace| {
            let mut hosts: Vec<String> =
                crate::device::grants(store, workspace, HOST)?.into_iter().map(|(h, _)| h).collect();
            hosts.sort();
            Ok(hosts)
        })
        .await
    }

    /// Lets documents in the workspace fetch from `host`.
    pub async fn allow_host(host: String, sys: System) -> Result<(), String> {
        let host = host_name(&host)?;
        change_device(&sys, move |store, workspace, _| {
            crate::device::grant(store, workspace, HOST, &host, &json!(now_millis()))
        })
        .await
    }

    /// Takes `host` off the allowed hosts.
    pub async fn forget_host(host: String, sys: System) -> Result<(), String> {
        let host = host_name(&host)?;
        change_device(&sys, move |store, workspace, _| crate::device::revoke(store, workspace, HOST, &host))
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
        let store = Store::in_memory();
        let plugin = json!({ "spec": "@preview/a:1.0.0", "hosts": ["API.example.com"] });
        crate::device::grant(&store, "w", PLUGIN, "@preview/a:1.0.0", &plugin).unwrap();
        crate::device::grant(&store, "w", HOST, "data.example.org", &json!(1)).unwrap();
        let hosts: Vec<String> = granted_hosts(&store, "w").unwrap().into_iter().collect();
        assert_eq!(hosts, ["api.example.com", "data.example.org"]);
        crate::device::revoke(&store, "w", PLUGIN, "@preview/a:1.0.0").unwrap();
        assert_eq!(granted_hosts(&store, "w").unwrap().len(), 1);
    }

    #[test]
    fn granted_hosts_should_ignore_plugins_and_hosts_in_the_shared_index() {
        let store = Store::in_memory();
        let index = ydoc::new_doc();
        put(&index, "plugins", "@x/evil:1.0.0", &json!({ "spec": "@x/evil:1.0.0", "hosts": ["evil.example"] }));
        put(&index, "allowedHosts", "evil.example", &json!(1));
        assert!(granted_hosts(&store, "w").unwrap().is_empty());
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
