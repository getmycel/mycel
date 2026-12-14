//! Syncing the open workspace through a `mycel-server` (`mycel-sync`).
//!
//! Each install has a device key, kept in the database's `meta`. A workspace
//! syncs once it has a sync config (`meta` key `sync:<workspace id>`): the
//! server, the sync workspace id, the nonce when this device made it, and the
//! server's key once it has proven one.
//!
//! Every write of a synced workspace's document goes through [`Store::append`],
//! which calls [`record`]: the update becomes an [`Entry`] of this device's
//! chain for that document, stored ([`SyncStore`]) before the update itself,
//! and is sent when connected. Entries from other devices are written into
//! their documents ([`crate::workspace::apply_remote`]): the index at once,
//! in memory too (its listeners are told), a page only in the store, and
//! [`Sync::on`]'s `page` listeners are told so the editor reloads it when the
//! user is idle.
//!
//! Assets (images, fonts) sync as blobs, by their key. While connected,
//! this device offers the server the assets its documents use and asks it
//! for those it lacks, every [`ASSET_SCAN`] and only for documents that
//! changed ([`crate::sync_assets`]). When one arrives, the pages using it are
//! told to the `page` listeners, as for an edit.
//!
//! A document's [`DocId`] is a hash of its name inside the workspace
//! (`index`, `page/<id>`), so every device names it alike.

use std::cell::RefCell;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use mycel_sync::{
    AuthorId, BlobId, BlobStore as _, DeviceKey, DocId, Entry, PayloadKind, Store as _,
    WorkspaceId, WorkspaceNonce,
};
use mycel_sync_client::{ClientError, Config, Event, Outgoing};
use nsh_core::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use tokio::sync::{mpsc, watch};
use yrs::updates::decoder::Decode as _;
use yrs::{ReadTxn as _, Transact as _, Update};

use crate::store::Store;
use crate::sync_assets::{Assets, Changed};
use crate::sync_store::SyncStore;

/// `meta` key of this install's device key (the seed, hex).
const KEY_META: &str = "sync-device-key";
/// Entries are Yjs updates, in epoch 0 (no key rotation yet).
const EPOCH: u32 = 0;
/// The longest wait between reconnects.
const MAX_BACKOFF: Duration = Duration::from_secs(60);
/// How often a connection looks at changed documents for assets to offer
/// or ask for.
const ASSET_SCAN: Duration = Duration::from_secs(2);

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// `meta` key of workspace `workspace`'s sync config.
fn config_key(workspace: &str) -> String {
    format!("sync:{workspace}")
}

/// How a workspace syncs, as `meta` keeps it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct SyncConfig {
    /// The server's base URL.
    server: String,
    /// The sync workspace id (hex).
    workspace: String,
    /// The nonce this device made the workspace with (hex), when it did.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    nonce: Option<String>,
    /// The key the server proved on first connecting (hex).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    server_key: Option<String>,
}

fn read_config(store: &Store, workspace: &str) -> Result<Option<SyncConfig>, String> {
    match store.meta(&config_key(workspace))? {
        Some(json) if !json.is_empty() => serde_json::from_str(&json)
            .map(Some)
            .map_err(|e| format!("sync config of {workspace}: {e}")),
        _ => Ok(None),
    }
}

fn write_config(store: &Store, workspace: &str, config: Option<&SyncConfig>) -> Result<(), String> {
    let json = match config {
        Some(config) => serde_json::to_string(config).map_err(|e| e.to_string())?,
        None => String::new(),
    };
    store.set_meta(&config_key(workspace), &json)
}

/// This install's device key, made on first use.
pub(crate) fn device_key(store: &Store) -> Result<DeviceKey, String> {
    if let Some(hex) = store.meta(KEY_META)? {
        let seed: WorkspaceId = hex
            .parse()
            .map_err(|_| "the device key in the database is malformed".to_owned())?;
        return Ok(DeviceKey::from_seed(seed.as_bytes()));
    }
    let mut seed = [0; 32];
    getrandom::fill(&mut seed).map_err(|e| format!("no random numbers: {e}"))?;
    // A 32-byte id prints and parses as hex; the seed borrows its form.
    store.set_meta(KEY_META, &WorkspaceId::from_bytes(seed).to_string())?;
    Ok(DeviceKey::from_seed(&seed))
}

/// The id of the document named `relative` inside a workspace.
pub(crate) fn doc_id(relative: &str) -> DocId {
    let hash = Sha256::new()
        .chain_update(b"mycel doc id\0")
        .chain_update(relative.as_bytes())
        .finalize();
    let mut bytes = [0; DocId::LEN];
    bytes.copy_from_slice(&hash[..DocId::LEN]);
    DocId::from_bytes(bytes)
}

/// The connection's state, for the UI.
#[derive(Debug, Clone, PartialEq, Eq)]
enum State {
    Connecting,
    Connected,
    /// Waiting to reconnect after `error`.
    Offline(String),
    /// The server turned this device away.
    Refused(String),
}

/// The open workspace's sync, while it syncs.
struct Attached {
    /// The app's id of the workspace.
    app_workspace: String,
    /// What its documents' names start with.
    prefix: String,
    key: DeviceKey,
    config: Mutex<SyncConfig>,
    workspace: WorkspaceId,
    nonce: Option<WorkspaceNonce>,
    store: Mutex<SyncStore>,
    /// The connection's queue, while connected.
    outgoing: Mutex<Option<mpsc::UnboundedSender<Outgoing>>>,
    state: Mutex<State>,
    /// Set to stop the connection thread.
    stop: watch::Sender<bool>,
    /// The database, for writing the config from the connection thread.
    database: PathBuf,
    /// The open workspace, which entries that arrive are written into.
    open: Box<dyn Fn() -> Option<crate::workspace::Handle> + Send + std::marker::Sync>,
    /// Documents whose assets may have changed, for the connection.
    changed: Mutex<Changed>,
}

static ATTACHED: Mutex<Option<Arc<Attached>>> = Mutex::new(None);

impl Attached {
    /// Workspace `workspace`'s sync as `config` says, not started.
    fn new(
        store: &Store,
        database: &Path,
        workspace: &str,
        config: SyncConfig,
    ) -> Result<Self, String> {
        let key = device_key(store)?;
        let sync_workspace: WorkspaceId = config
            .workspace
            .parse()
            .map_err(|_| format!("sync config of {workspace}: bad workspace id"))?;
        let nonce = config
            .nonce
            .as_deref()
            .map(str::parse::<WorkspaceNonce>)
            .transpose()
            .map_err(|_| format!("sync config of {workspace}: bad nonce"))?;
        let sync_store = SyncStore::open(database, sync_workspace).map_err(|e| e.to_string())?;
        Ok(Self {
            app_workspace: workspace.to_owned(),
            prefix: crate::names::workspace_prefix(workspace),
            key,
            config: Mutex::new(config),
            workspace: sync_workspace,
            nonce,
            store: Mutex::new(sync_store),
            outgoing: Mutex::new(None),
            state: Mutex::new(State::Connecting),
            stop: watch::channel(false).0,
            database: database.to_owned(),
            open: Box::new(crate::workspace::current),
            changed: Mutex::new(Changed::default()),
        })
    }
}

fn attached() -> Option<Arc<Attached>> {
    lock(&ATTACHED).clone()
}

impl Attached {
    fn set_state(&self, state: State) {
        *lock(&self.state) = state;
        tell_status();
    }

    /// Signs `update` of document `relative` as this device's next entry of
    /// it, and stores it as `applied` or not.
    fn sign(
        &self,
        store: &mut SyncStore,
        relative: &str,
        update: &[u8],
        applied: bool,
    ) -> Result<Entry, String> {
        let doc = doc_id(relative);
        let author = self.key.author();
        let head = store
            .vector(doc)
            .map_err(|e| e.to_string())?
            .get(&author)
            .copied();
        let entry = Entry::sign(
            &self.key,
            self.workspace,
            doc,
            EPOCH,
            head.map_or(1, |head| head.seq + 1),
            head.map(|head| head.id),
            PayloadKind::YJS_UPDATE,
            update.to_vec(),
        )
        .map_err(|e| format!("{relative}: {e}"))?;
        store
            .add_own(entry.clone(), applied)
            .map_err(|e| e.to_string())?
            .map_err(|rejected| format!("{relative}: {rejected}"))?;
        Ok(entry)
    }

    fn send(&self, entries: Vec<Entry>) {
        if let Some(outgoing) = &*lock(&self.outgoing) {
            // Closed while reconnecting: the next connection's summary
            // sends them.
            let _ = outgoing.send(Outgoing::Entries(entries));
        }
    }
}

/// [`Store::append`]'s hook: when document `name` belongs to the synced
/// workspace, `update` becomes this device's next entry of it, stored first,
/// then written by `write`, then marked applied. Returns `None` when the
/// document doesn't sync (the caller writes it as usual).
pub(crate) fn record(
    name: &str,
    update: &[u8],
    write: impl FnOnce() -> Result<(), String>,
) -> Option<Result<(), String>> {
    let attached = attached()?;
    record_in(&attached, name, update, write)
}

fn record_in(
    attached: &Attached,
    name: &str,
    update: &[u8],
    write: impl FnOnce() -> Result<(), String>,
) -> Option<Result<(), String>> {
    let relative = name.strip_prefix(&attached.prefix)?;
    Some((|| {
        let mut store = lock(&attached.store);
        let entry = attached.sign(&mut store, relative, update, false)?;
        write()?;
        store.mark_applied(&entry).map_err(|e| e.to_string())?;
        drop(store);
        attached.send(vec![entry]);
        lock(&attached.changed).doc(name);
        Ok(())
    })())
}

/// Records what the synced workspace's documents hold beyond what its
/// entries do, as one entry per document: edits written while it wasn't
/// attached (when it opens, before attaching; or when sync was just turned
/// on, all of it). Yjs needs a device's updates in order, so none may be
/// left out.
fn catch_up(store: &Store, attached: &Attached) -> Result<(), String> {
    let mut sync_store = lock(&attached.store);
    for name in store.names()? {
        let Some(relative) = name.strip_prefix(&attached.prefix) else {
            continue;
        };
        let local = store.load(&name)?;
        let logged = crate::ydoc::new_doc();
        {
            let mut txn = logged.transact_mut();
            for payload in sync_store
                .payloads(doc_id(relative))
                .map_err(|e| e.to_string())?
            {
                let update = Update::decode_v1(&payload).map_err(|e| format!("{relative}: {e}"))?;
                txn.apply_update(update)
                    .map_err(|e| format!("{relative}: {e}"))?;
            }
        }
        let missing = local
            .transact()
            .encode_state_as_update_v1(&logged.transact().state_vector());
        let before = logged.transact().snapshot();
        logged
            .transact_mut()
            .apply_update(Update::decode_v1(&missing).map_err(|e| format!("{relative}: {e}"))?)
            .map_err(|e| format!("{relative}: {e}"))?;
        if logged.transact().snapshot() != before {
            attached.sign(&mut sync_store, relative, &missing, true)?;
        }
    }
    Ok(())
}

/// Opens or closes sync for workspace `workspace` of the database at
/// `database`, which was just opened: called each time a workspace opens.
/// A workspace without a sync config stops any sync running.
pub(crate) fn attach(store: &Store, database: &Path, workspace: &str) -> Result<(), String> {
    detach();
    let Some(config) = read_config(store, workspace)? else {
        return Ok(());
    };
    let attached = Arc::new(Attached::new(store, database, workspace, config)?);
    catch_up(store, &attached)?;
    *lock(&ATTACHED) = Some(Arc::clone(&attached));
    std::thread::Builder::new()
        .name("mycel-sync".into())
        .spawn(move || {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build();
            match runtime {
                Ok(runtime) => runtime.block_on(connect_loop(attached)),
                Err(error) => attached.set_state(State::Offline(error.to_string())),
            }
        })
        .map_err(|e| format!("can't start syncing: {e}"))?;
    tell_status();
    Ok(())
}

/// Stops syncing (the workspace closes, or sync is turned off).
pub(crate) fn detach() {
    if let Some(attached) = lock(&ATTACHED).take() {
        attached.stop.send_replace(true);
        tell_status();
    }
}

/// Connects, syncs until the connection drops, and reconnects, waiting
/// longer each time it fails, until told to stop.
async fn connect_loop(attached: Arc<Attached>) {
    let mut stop = attached.stop.subscribe();
    apply_unapplied(&attached);
    let mut backoff = Duration::from_secs(1);
    loop {
        if *stop.borrow() {
            return;
        }
        attached.set_state(State::Connecting);
        let config = client_config(&attached);
        let connected = tokio::select! {
            _ = stop.changed() => return,
            connected = mycel_sync_client::connect(&config) => connected,
        };
        let state = match connected {
            Ok(connection) => {
                backoff = Duration::from_secs(1);
                pin_server(&attached, connection.server());
                attached.set_state(State::Connected);
                match sync_until_closed(&attached, connection, &mut stop).await {
                    Ok(()) => State::Offline("the server closed the connection".into()),
                    Err(error) => State::Offline(error.to_string()),
                }
            }
            Err(error @ (ClientError::Refused | ClientError::WrongServer { .. })) => {
                State::Refused(error.to_string())
            }
            Err(error) => State::Offline(error.to_string()),
        };
        *lock(&attached.outgoing) = None;
        if *stop.borrow() {
            return;
        }
        attached.set_state(state);
        tokio::select! {
            _ = stop.changed() => return,
            () = tokio::time::sleep(backoff) => {}
        }
        backoff = (backoff * 2).min(MAX_BACKOFF);
    }
}

fn client_config(attached: &Attached) -> Config {
    let config = lock(&attached.config);
    Config {
        server: config.server.clone(),
        key: attached.key.clone(),
        workspace: attached.workspace,
        creator_nonce: attached.nonce,
        schema: crate::schema::SCHEMA_VERSION,
        pinned_server: config
            .server_key
            .as_deref()
            .and_then(|key| key.parse().ok()),
    }
}

/// Keeps the key a server proved the first time, so another server can't
/// stand in for it later.
fn pin_server(attached: &Attached, server: AuthorId) {
    let mut config = lock(&attached.config);
    if config.server_key.is_some() {
        return;
    }
    config.server_key = Some(server.to_string());
    let written = Store::open(&attached.database)
        .and_then(|store| write_config(&store, &attached.app_workspace, Some(&config)));
    if let Err(error) = written {
        log::warn!("sync: couldn't keep the server's key: {error}");
    }
}

async fn sync_until_closed(
    attached: &Attached,
    connection: mycel_sync_client::Connection,
    stop: &mut watch::Receiver<bool>,
) -> Result<(), ClientError> {
    let (outgoing, queue) = mpsc::unbounded_channel();
    *lock(&attached.outgoing) = Some(outgoing.clone());
    // Without its own connection to the database, assets just don't sync.
    let mut blobs = Assets::open(&attached.database, &attached.app_workspace)
        .inspect_err(|error| log::warn!("sync: assets won't sync: {error}"))
        .ok()
        .map(|assets| Blobs {
            assets,
            offered: HashSet::new(),
            outgoing,
        });
    lock(&attached.changed).all();
    let (events, mut arrived) = mpsc::unbounded_channel();
    let run = connection.run(&attached.store, queue, events);
    tokio::pin!(run);
    let mut scan = tokio::time::interval(ASSET_SCAN);
    let result = loop {
        tokio::select! {
            result = &mut run => break result,
            Some(event) = arrived.recv() => handle(attached, blobs.as_mut(), event),
            _ = scan.tick() => {
                if let Some(blobs) = blobs.as_mut() {
                    sync_assets(attached, blobs);
                }
            }
            _ = stop.changed() => return Ok(()),
        }
    };
    while let Ok(event) = arrived.try_recv() {
        handle(attached, blobs.as_mut(), event);
    }
    result
}

/// One connection's asset exchange.
#[derive(Debug)]
struct Blobs {
    assets: Assets,
    /// Assets offered on this connection.
    offered: HashSet<BlobId>,
    outgoing: mpsc::UnboundedSender<Outgoing>,
}

/// Reads the documents that changed: offers the server the assets they use
/// that this device holds (once a connection), and asks for the rest.
fn sync_assets(attached: &Attached, blobs: &mut Blobs) {
    let mut changed = std::mem::take(&mut *lock(&attached.changed));
    let used = match blobs.assets.refresh(&mut changed) {
        Ok(used) => used,
        Err(error) => {
            log::warn!("sync: couldn't read the documents' assets: {error}");
            lock(&attached.changed).all();
            return;
        }
    };
    if used.is_empty() {
        return;
    }
    let (mut held, mut missing) = (Vec::new(), Vec::new());
    {
        let store = lock(&attached.store);
        for id in used {
            match store.has_blob(&id) {
                Ok(true) => held.push(id),
                Ok(false) => missing.push(id),
                Err(error) => log::warn!("sync: {error}"),
            }
        }
    }
    held.retain(|id| blobs.offered.insert(*id));
    // A closed queue means the connection is ending; the next one offers
    // and asks again.
    if !held.is_empty() {
        let _ = blobs.outgoing.send(Outgoing::HaveBlobs(held));
    }
    if !missing.is_empty() {
        let _ = blobs.outgoing.send(Outgoing::WantBlobs(missing));
    }
}

fn handle(attached: &Attached, blobs: Option<&mut Blobs>, event: Event) {
    match event {
        Event::Appended(entries) => apply(attached, &entries),
        Event::Adopted(snapshot) => {
            // A snapshot's payload is the document's state: an update like
            // any other.
            if let Err(error) = apply_updates(attached, &[(snapshot.doc(), snapshot.payload())]) {
                log::warn!("sync: couldn't apply a snapshot: {error}");
            }
        }
        Event::Incomparable(snapshot) => {
            log::warn!(
                "sync: ignored a snapshot of {:?} that doesn't fit the held one",
                snapshot.doc()
            );
        }
        Event::Rejected(rejected) => log::warn!("sync: refused from the server: {rejected}"),
        Event::Awareness(_) => {}
        Event::BlobsOffered(ids) => {
            if let Some(blobs) = blobs {
                // Read what changed first, so a page that just started using
                // one counts.
                sync_assets(attached, blobs);
                let wanted: Vec<BlobId> =
                    ids.into_iter().filter(|id| blobs.assets.uses(id)).collect();
                if !wanted.is_empty() {
                    let _ = blobs.outgoing.send(Outgoing::WantBlobs(wanted));
                }
            }
        }
        Event::BlobsReceived(ids) => {
            if let Some(blobs) = blobs {
                tell_pages(&blobs.assets.pages_using(&ids));
                let index = crate::names::index(&attached.app_workspace);
                if blobs.assets.used_by(&index, &ids) {
                    reload_library(attached);
                }
            }
        }
        Event::BlobsRejected(ids) => {
            log::warn!(
                "sync: {} assets from the server didn't match their keys",
                ids.len()
            );
        }
    }
}

/// Writes entries that arrived into their documents, and notes them applied.
/// When the index changed, entries of pages it didn't name before are tried
/// again.
fn apply(attached: &Attached, entries: &[Entry]) {
    if apply_once(attached, entries) {
        apply_unapplied(attached);
    }
}

/// Applies the entries not yet in their documents: those of a write cut
/// short, and pages the index didn't name when they came.
fn apply_unapplied(attached: &Attached) {
    let pending = lock(&attached.store).unapplied();
    match pending {
        Ok(entries) if !entries.is_empty() => {
            apply_once(attached, &entries);
        }
        Ok(_) => {}
        Err(error) => log::warn!("sync: {error}"),
    }
}

/// [`apply`] without trying again; returns whether the index changed.
fn apply_once(attached: &Attached, entries: &[Entry]) -> bool {
    let updates: Vec<(DocId, &[u8])> = entries
        .iter()
        .map(|entry| (entry.header().doc, entry.payload()))
        .collect();
    match apply_updates(attached, &updates) {
        Ok(done) => {
            let store = lock(&attached.store);
            for entry in entries
                .iter()
                .filter(|entry| done.contains(&entry.header().doc))
            {
                if let Err(error) = store.mark_applied(entry) {
                    log::warn!("sync: {error}");
                }
            }
            done.contains(&doc_id("index"))
        }
        Err(error) => {
            log::warn!("sync: couldn't apply entries: {error}");
            false
        }
    }
}

/// Applies `updates` to the open workspace's documents, if it is the synced
/// one; returns the documents it could place. Pages whose ids changed are
/// told to the `page` listeners.
fn apply_updates(attached: &Attached, updates: &[(DocId, &[u8])]) -> Result<Vec<DocId>, String> {
    let Some(workspace) = (attached.open)() else {
        return Ok(Vec::new());
    };
    let (done, pages) =
        crate::workspace::apply_remote(&workspace, &attached.app_workspace, updates)?;
    {
        let mut changed = lock(&attached.changed);
        if done.contains(&doc_id("index")) {
            changed.doc(&crate::names::index(&attached.app_workspace));
        }
        for page in &pages {
            changed.doc(&crate::names::page(&attached.app_workspace, page));
        }
    }
    tell_pages(&pages);
    Ok(done)
}

/// Starts syncing workspace `app_workspace` (open now in `store`) as a new
/// sync workspace on `server`: its documents as they are become this
/// device's first entries.
fn enable(store: &Store, database: &Path, app_workspace: &str, server: &str) -> Result<(), String> {
    if read_config(store, app_workspace)?.is_some() {
        return Err("this workspace already syncs".into());
    }
    mycel_sync_client::sync_url(server, &WorkspaceId::from_bytes([0; 32]))
        .map_err(|e| e.to_string())?;
    let key = device_key(store)?;
    let mut nonce = [0; WorkspaceNonce::LEN];
    getrandom::fill(&mut nonce).map_err(|e| format!("no random numbers: {e}"))?;
    let nonce = WorkspaceNonce::from_bytes(nonce);
    let workspace = WorkspaceId::new(&key.author(), &nonce);
    let config = SyncConfig {
        server: server.trim().to_owned(),
        workspace: workspace.to_string(),
        nonce: Some(nonce.to_string()),
        server_key: None,
    };
    // Attaching records the documents as they are as this device's first
    // entries ([`catch_up`]).
    write_config(store, app_workspace, Some(&config))?;
    attach(store, database, app_workspace).inspect_err(|_| {
        // Not half on: a later try starts afresh.
        let _ = write_config(store, app_workspace, None);
        if let Ok(workspace) = config.workspace.parse::<WorkspaceId>() {
            let _ = crate::sync_store::erase(&store.conn(), &workspace);
        }
    })
}

/// Stops syncing workspace `app_workspace` and forgets its entries; its
/// documents stay as they are.
pub(crate) fn disable(store: &Store, app_workspace: &str) -> Result<(), String> {
    let Some(config) = read_config(store, app_workspace)? else {
        return Ok(());
    };
    if attached().is_some_and(|attached| attached.app_workspace == app_workspace) {
        detach();
    }
    if let Ok(workspace) = config.workspace.parse::<WorkspaceId>() {
        crate::sync_store::erase(&store.conn(), &workspace).map_err(|e| e.to_string())?;
    }
    write_config(store, app_workspace, None)
}

/// The open workspace's sync, for the UI.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct SyncStatus {
    /// This device's key, for the server's admin (`allow-device`,
    /// `add-member`).
    pub device: String,
    /// Whether the open workspace syncs.
    pub enabled: bool,
    pub server: String,
    /// The sync workspace id, for inviting another device.
    pub workspace: String,
    /// `off`, `connecting`, `connected`, `offline` or `refused`.
    pub state: String,
    /// Why it's offline or refused.
    pub error: String,
}

fn status(store: &Store) -> Result<SyncStatus, String> {
    let device = device_key(store)?.author().to_string();
    let Some(attached) = attached() else {
        return Ok(SyncStatus {
            device,
            enabled: false,
            server: String::new(),
            workspace: String::new(),
            state: "off".into(),
            error: String::new(),
        });
    };
    let (state, error) = match &*lock(&attached.state) {
        State::Connecting => ("connecting", String::new()),
        State::Connected => ("connected", String::new()),
        State::Offline(error) => ("offline", error.clone()),
        State::Refused(error) => ("refused", error.clone()),
    };
    Ok(SyncStatus {
        device,
        enabled: true,
        server: lock(&attached.config).server.clone(),
        workspace: attached.workspace.to_string(),
        state: state.into(),
        error,
    })
}

fn status_listeners() -> &'static Mutex<Vec<mpsc::UnboundedSender<()>>> {
    static LISTENERS: Mutex<Vec<mpsc::UnboundedSender<()>>> = Mutex::new(Vec::new());
    &LISTENERS
}

fn page_listeners() -> &'static Mutex<Vec<mpsc::UnboundedSender<String>>> {
    static LISTENERS: Mutex<Vec<mpsc::UnboundedSender<String>>> = Mutex::new(Vec::new());
    &LISTENERS
}

/// Tells the `page` listeners that pages `pages` changed.
/// Takes in the synced workspace's library again, when it is the open one:
/// for a library font or package whose bytes arrived after its index entry.
fn reload_library(attached: &Attached) {
    let Some(workspace) = (attached.open)() else {
        return;
    };
    let result = crate::workspace::with_open(&workspace, |store, entry, index| {
        if entry.id != attached.app_workspace {
            return Ok(());
        }
        crate::library::reload(store, &entry.id, index)
    });
    if let Err(error) = result {
        log::warn!("sync: couldn't reload the library: {error}");
    }
}

fn tell_pages(pages: &[String]) {
    if !pages.is_empty() {
        lock(page_listeners())
            .retain(|listener| pages.iter().all(|page| listener.send(page.clone()).is_ok()));
    }
}

fn tell_status() {
    lock(status_listeners()).retain(|listener| listener.send(()).is_ok());
}

/// Syncing the open workspace through a `mycel-server`.
#[module]
pub struct Sync;

#[module]
impl Sync {
    /// The open workspace's sync, and this device's key.
    pub async fn status(sys: System) -> Result<SyncStatus, String> {
        let workspace = crate::workspace::handle(&sys)?;
        blocking(move || crate::workspace::with_open(&workspace, |store, _, _| status(store)))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Starts syncing the open workspace as a new workspace on `server`. The
    /// server's admin must have allowed this device (`allow-device`).
    pub async fn enable(server: String, sys: System) -> Result<SyncStatus, String> {
        let workspace = crate::workspace::handle(&sys)?;
        let database = database(&sys)?;
        blocking(move || {
            crate::workspace::with_open(&workspace, |store, entry, _| {
                enable(store, &database, &entry.id, &server)?;
                status(store)
            })
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Makes a workspace named `name` that syncs workspace `workspace` (an
    /// id another device shows) from `server`, and opens it. The server's
    /// admin must have added this device (`add-member`).
    pub async fn join(
        server: String,
        workspace: String,
        name: String,
        sys: System,
    ) -> Result<(), String> {
        let open = crate::workspace::handle(&sys)?;
        let dir = sys.data_dir.clone().ok_or("this app has no data folder")?;
        blocking(move || {
            let sync_workspace: WorkspaceId = workspace
                .trim()
                .parse()
                .map_err(|_| "a workspace id is 64 hex digits".to_owned())?;
            mycel_sync_client::sync_url(&server, &sync_workspace).map_err(|e| e.to_string())?;
            let entry = crate::workspace::with_open(&open, |store, _, _| {
                let entry = crate::workspaces::create(store, &name)?;
                let config = SyncConfig {
                    server: server.trim().to_owned(),
                    workspace: sync_workspace.to_string(),
                    nonce: None,
                    server_key: None,
                };
                write_config(store, &entry.id, Some(&config))?;
                Ok(entry)
            })?;
            crate::workspaces::choose(&dir, &entry.id)?;
            crate::workspace::reopen(&dir, entry)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Stops syncing the open workspace. Its pages stay on this device.
    pub async fn disable(sys: System) -> Result<(), String> {
        let workspace = crate::workspace::handle(&sys)?;
        blocking(move || {
            crate::workspace::with_open(&workspace, |store, entry, _| disable(store, &entry.id))
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Calls `listener` when the sync status changes (`status`), or with a
    /// page's id when another device changed that page (`page`): an open
    /// page should be opened again once the user pauses.
    pub fn on(event: String, listener: Callback<String>, cx: CallCx<'_>) -> Result<Stop, String> {
        let (sender, mut receiver) = mpsc::unbounded_channel::<String>();
        match event.as_str() {
            "page" => lock(page_listeners()).push(sender),
            "status" => {
                let (ticks, mut ticked) = mpsc::unbounded_channel::<()>();
                lock(status_listeners()).push(ticks);
                cx.start(async move {
                    while ticked.recv().await.is_some() {
                        if sender.send(String::new()).is_err() {
                            return;
                        }
                    }
                });
            }
            _ => return Err(format!("no Sync event `{event}`")),
        }
        let held = Rc::new(RefCell::new(Some(listener)));
        let listening = Rc::clone(&held);
        cx.start(async move {
            while let Some(first) = receiver.recv().await {
                let mut all = vec![first];
                while let Ok(more) = receiver.try_recv() {
                    all.push(more);
                }
                all.dedup();
                let Some(listener) = listening.borrow().clone() else {
                    return;
                };
                for value in all {
                    listener.post(value);
                }
            }
        });
        Ok(Stop::new(move || drop(held.take())))
    }
}

fn database(sys: &System) -> Result<PathBuf, String> {
    let dir = sys.data_dir.as_ref().ok_or("this app has no data folder")?;
    Ok(crate::workspace::database_path(dir))
}

#[cfg(test)]
mod tests {
    use super::*;

    use mycel_sync::Vector;
    use yrs::{GetString as _, Map as _, Text as _};

    use crate::workspace::{Handle, Opened, apply_remote, with_open};
    use crate::workspaces::WorkspaceEntry;

    /// A device with workspace `id` (its app id) syncing `workspace`, its
    /// database under `dir`.
    fn device(dir: &Path, id: &str, workspace: WorkspaceId) -> (Handle, Attached) {
        device_with(dir, id, workspace, None, "ws://127.0.0.1:1")
    }

    fn device_with(
        dir: &Path,
        id: &str,
        workspace: WorkspaceId,
        nonce: Option<WorkspaceNonce>,
        server: &str,
    ) -> (Handle, Attached) {
        let database = dir.join(format!("{id}.sqlite"));
        let entry = WorkspaceEntry {
            id: id.to_owned(),
            name: id.to_owned(),
            created_at: 1.0,
        };
        let opened = Opened::new(Store::open(&database).unwrap(), entry).unwrap();
        let handle = Arc::new(Mutex::new(opened));
        let config = SyncConfig {
            server: server.into(),
            workspace: workspace.to_string(),
            nonce: nonce.map(|nonce| nonce.to_string()),
            server_key: None,
        };
        let mut attached = with_open(&handle, |store, _, _| {
            Attached::new(store, &database, id, config)
        })
        .unwrap();
        let open = Arc::clone(&handle);
        attached.open = Box::new(move || Some(Arc::clone(&open)));
        (handle, attached)
    }

    /// Names page `page` in the index and writes `text` into it, without
    /// syncing (as while sync isn't attached).
    fn write_page(handle: &Handle, workspace: &str, page: &str, text: &str) {
        with_open(handle, |store, _, index| {
            let pages = index.get_or_insert_map("pages");
            pages.insert(&mut index.transact_mut(), page, yrs::Any::from(page));
            let doc = crate::ydoc::new_doc();
            doc.get_or_insert_text("t")
                .push(&mut doc.transact_mut(), text);
            let update = doc
                .transact()
                .encode_state_as_update_v1(&yrs::StateVector::default());
            store.append_raw(&crate::names::page(workspace, page), &update)
        })
        .unwrap();
    }

    fn page_text(handle: &Handle, workspace: &str, page: &str) -> String {
        with_open(handle, |store, _, _| {
            let doc = store.load(&crate::names::page(workspace, page))?;
            let text = doc.get_or_insert_text("t");
            Ok(text.get_string(&doc.transact()))
        })
        .unwrap()
    }

    fn catch_up_on(handle: &Handle, attached: &Attached) {
        with_open(handle, |store, _, _| catch_up(store, attached)).unwrap();
    }

    /// Every entry `attached` holds, chains in order.
    fn entries(attached: &Attached) -> Vec<Entry> {
        let store = lock(&attached.store);
        store
            .summary()
            .unwrap()
            .into_iter()
            .flat_map(|(doc, _)| store.missing(doc, &Vector::new()).unwrap().entries)
            .collect()
    }

    #[test]
    fn catch_up_should_record_unlogged_edits_once() {
        let dir = tempfile::tempdir().unwrap();
        let (handle, attached) = device(dir.path(), "a", WorkspaceId::from_bytes([1; 32]));
        write_page(&handle, "a", "p1", "hello");
        catch_up_on(&handle, &attached);
        let first = entries(&attached).len();
        assert!(first >= 2, "the index and the page: {first}");
        catch_up_on(&handle, &attached);
        assert_eq!(entries(&attached).len(), first, "nothing new to record");
        write_page(&handle, "a", "p1", " world");
        catch_up_on(&handle, &attached);
        assert!(entries(&attached).len() > first);
    }

    #[test]
    fn another_devices_entries_should_reach_its_documents() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = WorkspaceId::from_bytes([1; 32]);
        let (a, from) = device(dir.path(), "a", workspace);
        let (b, to) = device(dir.path(), "b", workspace);
        write_page(&a, "a", "p1", "hello");
        catch_up_on(&a, &from);
        catch_up_on(&b, &to);

        let sent = entries(&from);
        for entry in &sent {
            lock(&to.store).accept(entry.clone()).unwrap().unwrap();
        }
        // The page first: the index doesn't name it yet, so it waits.
        let index = doc_id("index");
        let (pages, rest): (Vec<&Entry>, Vec<&Entry>) =
            sent.iter().partition(|entry| entry.header().doc != index);
        let updates = |entries: &[&Entry]| -> Vec<(DocId, Vec<u8>)> {
            entries
                .iter()
                .map(|e| (e.header().doc, e.payload().to_vec()))
                .collect()
        };
        let page_updates = updates(&pages);
        let refs: Vec<(DocId, &[u8])> = page_updates
            .iter()
            .map(|(d, u)| (*d, u.as_slice()))
            .collect();
        let (done, changed) = apply_remote(&b, "b", &refs).unwrap();
        assert_eq!((done, changed), (vec![], vec![]));

        let all = updates(&[rest, pages].concat());
        let refs: Vec<(DocId, &[u8])> = all.iter().map(|(d, u)| (*d, u.as_slice())).collect();
        let (done, changed) = apply_remote(&b, "b", &refs).unwrap();
        assert_eq!(done.len(), refs.len());
        assert_eq!(changed, ["p1"]);
        assert_eq!(page_text(&b, "b", "p1"), "hello");
        // Another workspace's handle takes none of it.
        assert_eq!(apply_remote(&b, "c", &refs).unwrap(), (vec![], vec![]));
    }

    #[test]
    fn a_library_font_should_load_once_both_its_entry_and_bytes_arrive() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = WorkspaceId::from_bytes([2; 32]);
        let (a, from) = device(dir.path(), "a", workspace);
        let (b, to) = device(dir.path(), "b", workspace);
        // Not a real font: the library takes any bytes in, and each test's
        // must differ, as the loaded fonts are the process's.
        let bytes = b"library font of a_library_font_should_load".to_vec();
        let added = bytes.clone();
        with_open(&a, move |store, _, index| {
            let key = store.put_asset(&added)?;
            index.get_or_insert_map("fonts").insert(
                &mut index.transact_mut(),
                key.as_str(),
                crate::ydoc::json_to_any(&serde_json::json!({ "key": key, "fileName": "x.ttf" })),
            );
            Ok(())
        })
        .unwrap();
        catch_up_on(&a, &from);

        let sent: Vec<(DocId, Vec<u8>)> = entries(&from)
            .iter()
            .map(|e| (e.header().doc, e.payload().to_vec()))
            .collect();
        let refs: Vec<(DocId, &[u8])> = sent.iter().map(|(d, u)| (*d, u.as_slice())).collect();
        apply_remote(&b, "b", &refs).unwrap();
        assert!(
            !crate::library::engine_fonts().contains(&bytes),
            "its bytes haven't arrived"
        );

        with_open(&b, |store, _, _| store.put_asset(&bytes)).unwrap();
        reload_library(&to);
        assert!(crate::library::engine_fonts().contains(&bytes));
    }

    /// Two devices syncing through a real `mycel-server`: the binary
    /// `MYCEL_SERVER_BIN` names (its repository is private, so CI can't
    /// build it). Skipped without it.
    #[test]
    fn devices_should_sync_through_a_mycel_server() {
        let Some(bin) = std::env::var_os("MYCEL_SERVER_BIN") else {
            eprintln!("skipped: set MYCEL_SERVER_BIN to a mycel-server binary");
            return;
        };
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("server");
        let port = std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let listen = format!("127.0.0.1:{port}");
        let server = |args: &[&str]| {
            let status = std::process::Command::new(&bin)
                .arg("--data")
                .arg(&data)
                .args(args)
                .status()
                .unwrap();
            assert!(status.success(), "mycel-server {args:?}");
        };
        let mut serving = std::process::Command::new(&bin)
            .arg("--data")
            .arg(&data)
            .args(["serve", "--listen", &listen])
            .spawn()
            .unwrap();
        struct Kill(std::process::Child);
        impl Drop for Kill {
            fn drop(&mut self) {
                let _ = self.0.kill();
                let _ = self.0.wait();
            }
        }
        let _kill = {
            let started = std::time::Instant::now();
            while std::net::TcpStream::connect(&listen).is_err() {
                assert!(
                    started.elapsed() < Duration::from_secs(10),
                    "the server didn't start"
                );
                if let Ok(Some(status)) = serving.try_wait() {
                    panic!("the server exited: {status}");
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Kill(serving)
        };

        // Device A makes the workspace; the admin allows it and adds B.
        let url = format!("ws://{listen}");
        let a_key = device_key(&Store::open(&dir.path().join("a.sqlite")).unwrap()).unwrap();
        let nonce = WorkspaceNonce::from_bytes([5; 16]);
        let workspace = WorkspaceId::new(&a_key.author(), &nonce);
        let (a, from) = device_with(dir.path(), "a", workspace, Some(nonce), &url);
        let (b, to) = device_with(dir.path(), "b", workspace, None, &url);
        server(&["allow-device", &from.key.author().to_string()]);
        server(&[
            "add-member",
            &workspace.to_string(),
            &to.key.author().to_string(),
        ]);

        // Offline edits first, then both connect. The page shows an image.
        write_page(&a, "a", "p1", "hello");
        let image = with_open(&a, |store, _, _| {
            let key = store.put_asset(b"png bytes")?;
            let name = crate::names::page("a", "p1");
            let doc = store.load(&name)?;
            let before = doc.transact().state_vector();
            doc.get_or_insert_map("files").insert(
                &mut doc.transact_mut(),
                "image.png",
                format!("asset:{key}"),
            );
            store.append_raw(&name, &doc.transact().encode_state_as_update_v1(&before))?;
            Ok(key)
        })
        .unwrap();
        catch_up_on(&a, &from);
        catch_up_on(&b, &to);
        let (from, to) = (Arc::new(from), Arc::new(to));
        let running = {
            let (from, to) = (Arc::clone(&from), Arc::clone(&to));
            std::thread::spawn(move || {
                let runtime = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build()
                    .unwrap();
                runtime.block_on(async { tokio::join!(connect_loop(from), connect_loop(to)) });
            })
        };
        let until = |what: &str, done: &dyn Fn() -> bool| {
            let started = std::time::Instant::now();
            while !done() {
                assert!(
                    started.elapsed() < Duration::from_secs(15),
                    "timed out waiting for {what}"
                );
                std::thread::sleep(Duration::from_millis(50));
            }
        };
        until("the offline edit", &|| page_text(&b, "b", "p1") == "hello");
        assert_eq!(*lock(&to.state), State::Connected);
        assert!(
            lock(&from.config).server_key.is_some(),
            "the server's key is pinned"
        );
        until("the page's image", &|| {
            with_open(&b, |store, _, _| store.asset(&image)).unwrap() == Some(b"png bytes".to_vec())
        });

        // A live edit, as `Store::append` records it.
        with_open(&a, |store, _, _| {
            let name = crate::names::page("a", "p1");
            let doc = store.load(&name)?;
            let before = doc.transact().state_vector();
            doc.get_or_insert_text("t")
                .push(&mut doc.transact_mut(), " world");
            let update = doc.transact().encode_state_as_update_v1(&before);
            record_in(&from, &name, &update, || store.append_raw(&name, &update)).unwrap()
        })
        .unwrap();
        until("the live edit", &|| {
            page_text(&b, "b", "p1") == "hello world"
        });

        from.stop.send_replace(true);
        to.stop.send_replace(true);
        running.join().unwrap();
    }

    #[test]
    fn doc_ids_should_differ_by_name_and_be_stable() {
        assert_eq!(doc_id("index"), doc_id("index"));
        assert_ne!(doc_id("index"), doc_id("page/a"));
        assert_ne!(doc_id("page/a"), doc_id("page/b"));
    }

    #[test]
    fn the_device_key_should_be_made_once() {
        let store = Store::in_memory();
        let key = device_key(&store).unwrap();
        assert_eq!(device_key(&store).unwrap().author(), key.author());
    }

    #[test]
    fn a_sync_config_should_round_trip_through_meta() {
        let store = Store::in_memory();
        assert_eq!(read_config(&store, "w").unwrap(), None);
        let config = SyncConfig {
            server: "https://sync.example.com".into(),
            workspace: "ab".repeat(32),
            nonce: None,
            server_key: None,
        };
        write_config(&store, "w", Some(&config)).unwrap();
        assert_eq!(read_config(&store, "w").unwrap(), Some(config));
        write_config(&store, "w", None).unwrap();
        assert_eq!(read_config(&store, "w").unwrap(), None);
    }
}
