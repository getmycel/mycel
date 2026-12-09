# Collaboration and sync: tailnet P2P, E2EE relay, mesh

Status: **design exploration, nothing built.** Recorded 2026-12-05 from a design review (Fable, read-only,
nothing run) plus follow-up discussion. Library statuses are release and push dates read on 2026-12-05.
Claims marked *inferred* come from reading code, not from running it.

The question: how editors could collaborate in real time either peer-to-peer over Tailscale or through
an end-to-end encrypted relay, with offline editing that merges on reconnect. A later question: whether a
mesh of devices could give "mycelium-like" sync with no required hub.

## Recommendation

1. Build **one sync core** and ship it first as **one always-on peer on the tailnet**. This is a headless
   `mycel-sync` on the homeserver: an axum WebSocket that runs y-sync and awareness through `yrs::sync`
   and keeps an update log. It is PLAN milestone 2 without OIDC and Postgres, so nothing is thrown away.
2. Treat the E2EE relay as a later **per-workspace "sealed" mode** of the same server. On a server you own
   it mainly protects against server compromise. It costs everything that decodes content on the server:
   the indexer, search, publishing and share links.
3. Use the **OS Tailscale client**; don't embed one.
4. Fix the **five prerequisites** below before any sync ships.

Either option needs an always-on node. Pure P2P merges only when two devices are online at the same
moment, so a phone edited on the train and a laptop opened later never meet. The options differ in whether
that node can read the content.

## Architecture

### Shared core
- Local truth stays as it is: one `Y.Doc` per page plus the index doc, each stored as an update log.
- Add a `SyncProvider` beside `DocStorage` in `@mycel/store`. Each remote is a message channel, and an
  update from one remote is forwarded to the others. Yjs updates are idempotent, so loops in a mesh die out.
- **Transport: WebSocket everywhere**, since it is the one thing a browser can dial. WebRTC, WebTransport
  and libp2p add signalling, certificates or weight and gain nothing on a tailnet.
- **Tauri: keep the socket in Rust**, as `native-store.ts` does for storage. Closed pages then sync
  straight into SQLite. `yrs::alt` has `merge_updates_v1`, `diff_updates_v1` and
  `encode_state_vector_from_update_v1`, which work on raw updates without loading a doc.
- Awareness rides the same socket and is never persisted.

### (A) Tailnet
- WireGuard already encrypts and authenticates devices, so a plain WebSocket on the tailnet interface is
  enough.
- Don't embed Tailscale yet. `tailscale-rs` 0.7.1 calls itself preview and doesn't support Android or iOS,
  and an embedded client makes each app its own tailnet node with its own login.
- Discovery: v1 uses one configured MagicDNS name per workspace. v2 keeps a `devices` map in the index doc,
  so pairing with one peer teaches you the rest.
- Browsers can't listen, and an HTTPS page can open only `wss:`. The peer needs a certificate (Tailscale's
  `ts.net` HTTPS certs) or must serve the SPA itself. Plain `http://100.x` isn't a secure context, so the
  service worker and `crypto.randomUUID()` fail there.
- Both CSPs (`tauri.conf.json`, `apps/web-host/_headers`) have `connect-src 'self' … https:` with no `wss:`
  (not tested in a browser).

### (B) E2EE relay
- The relay keeps an ordered log per workspace: `(seq, doc, epoch, sender key, nonce, ciphertext,
  signature)`, the latest snapshot per doc, live fan-out and blobs. It is PLAN §4's `ydoc_updates` and
  `ydoc_snapshots` holding ciphertext.
- A blind relay can't answer y-sync step 1. Pull becomes "entries after seq N". Push becomes
  `encodeStateAsUpdate(doc, ackedSV)`, where `ackedSV` is the state vector saved at the relay's last ack.
- One envelope and one local store serve two handshakes: ask a plaintext peer what it has, and remember
  what a blind one has.

## Offline-first
- Persistence already exists: `y-indexeddb` on the web (trims at 500 updates) and SQLite `doc_updates` on
  Tauri (compacted past 64 updates on load). Add a per-remote `ackedSV` and cursor.
- Reconnect: sync the index doc first, then compare a hash of each page's state vector and sync only the
  pages that differ.
- Compaction: merging updates is always safe. Keep Yjs GC on. Build version history from periodic
  full-state blobs; `Y.Snapshot` needs GC off.
- Blobs (assets, packages, fonts) need their own lane: have/want by hash, fetched lazily.

## E2EE design
- **Keys:** per-device Ed25519 and X25519 keys. A workspace key per epoch, with doc keys derived from it by
  HKDF. XChaCha20-Poly1305, with the doc id, epoch and sender as associated data. Written once in Rust,
  built for native and WASM.
- **Membership:** a signed chain rooted in the creator's key. A server can introduce devices but can't
  forge a member.
  - Adding a member wraps the current key to the new device.
  - Removing a member starts a new epoch and writes a fresh snapshot under it. What the removed member
    already fetched stays readable.
  - A recovery key is mandatory.
  - Skip MLS in v1: its forward secrecy fights "a new member reads history".
- **Snapshots:** a writer that has applied everything through seq N uploads an encrypted full state. The
  relay accepts it only if N is the head, then prunes the log. It keeps the previous few snapshots.
- **Leaks:** document count, update sizes and timing, the membership graph, IP addresses, and the URLs
  sent through the resource broker. Asset keys are SHA-256 of the plaintext today; use an HMAC under the
  workspace key instead.
- **Lost in sealed workspaces:** server indexing and search, server-side publishing, plaintext comments
  and share links.

## Mesh ("mycelium") direction

Yjs merges are commutative and idempotent. So if any two neighbours exchange state vectors and the missing
updates, convergence spreads hop by hop over whatever path exists. The hub then becomes one node that
happens to stay up.

- **Every device is a node.** It keeps a replica, serves its neighbours, and forwards what it received.
- **Discovery in layers:** the tailnet, LAN mDNS, and later phone-to-phone proximity (Android Nearby
  Connections, Apple Multipeer). Offline devices can carry edits between places.
- **Content-addressed blobs** can be fetched from any peer that has them, in the style of BitTorrent or
  iroh-blobs.
- **Sealed envelopes** let devices that aren't members carry ciphertext they can't read.
- **Limits:**
  - Browsers can only be leaves.
  - iOS and Android can't run background listeners, so mobile nodes join opportunistically.
  - A mesh needs E2EE and signed membership.
  - Each node needs a rule for which data it keeps (partial replication).
  - Revocation only covers future data.
- **Candidate stacks** (unverified until the follow-up review): iroh (QUIC with NAT traversal, gossip,
  blobs), p2panda (Rust, built on iroh, group encryption), libp2p gossipsub.
- **Staging:**
  1. M1 hub with a peer-symmetric protocol.
  2. Desktops connect to known peers and forward updates.
  3. LAN discovery.
  4. iroh transport.
  5. Sealed carriers.
  6. Mobile proximity.

The deeper mesh review is in **Mesh review findings** below, and it amends parts of this doc.

## Milestones
- **M1:** headless hub plus the provider in the web and Tauri apps. Auth is tailnet reachability, narrowed
  by Tailscale ACLs. Joining opens the remote workspace as a separate one and never auto-merges the local
  `mycel-index`. The proof: two devices edit offline, then converge. Postgres arrives with M3, so the
  SQLite decision isn't reopened. Per the mesh review, M1 also brings in device keys, signed per-author
  entries and snapshots, and peer-symmetric messages (see M5). The `store.rs` schema can't be reused as it
  is.
- **M2:** the listener embedded in the desktop app, plus the `devices` map.
- **M3:** PLAN M2/M3 (OIDC, Postgres, ACL).
- **M4:** sealed workspaces.
- All of it lives in one crate, `crates/sync`: the envelope, the y-sync handler and the log-store trait.

## Prerequisites (bugs that matter once two devices write)
1. **Older clients destroy newer content.** `Collaboration` runs without `enableContentCheck`, so
   `y-tiptap` deletes shared nodes the local schema can't build, and the deletion syncs
   (`y-tiptap` `createNodeFromYElement.ts:148-158`; set up in `useEditorSession.ts` and
   `ChapterEditor.vue`). `updateYFragment.ts:46-50` also drops attributes the schema doesn't know
   (*inferred*). Fix: enable the content check, add a schema version to each page and to the handshake, and
   refuse to bind the editor to a newer page.
2. **The index doc isn't merge-safe.** `PageMeta` is one plain object per page. `move`, `rename`,
   `setStarred` and `touch` each rewrite it whole (`packages/store/src/index.ts:506-563`), so concurrent
   edits erase each other. Use a nested `Y.Map` per page. Concurrent moves can create parent cycles
   (*inferred*).
3. **Device permissions sit in the shared index.** The `allowedHosts` and `plugins` maps, and the local
   path in `file`, would sync to every writer (*inferred*). Move them to per-device storage.
4. **Docs have no workspace scope.** They're named `mycel-index` and `mycel-page-<id>`; prefix them with
   the workspace id.
5. **Lazy conversion is a write.** `toBlocks` replaces the `sources` entry (`useShownFile.ts:101-111`), so
   concurrent conversions or text edits lose one side (*inferred*).

## Other risks
- **Permissions:** without a server, the unit of permission is the workspace, because the index doc shows
  every title. Revocation never applies to data already fetched.
- **Typst merges:** edits inside raw blocks or a `Y.Text` source can merge into broken Typst, which shows
  up as diagnostics. Function-block arguments are last-writer-wins. Importing the same file on two offline
  devices duplicates it.
- **Mobile:** no background sockets. Sync when the app comes to the foreground and flush when it pauses.
  Android IPC sends bytes as JSON arrays, another reason to keep networking in Rust.

## Prior art (checked 2026-12-05)

| Project | Status | Use |
|---|---|---|
| Secsync | last release 2024-06: dormant | Design reference for E2EE Yjs |
| y-sweet | v0.9.1 2025-09: slow | Yjs server on S3 |
| automerge-repo sync server, Keyhive | `keyhive_core` 0.13.0 2026-12-01: active, pre-1.0 | Closest E2EE-CRDT work |
| Jazz | 2.0.0-beta.7 2026-12-01: active | Group keys, own CRDT |
| any-sync (Anytype) | pushed 2026-12-02: active, Go | Signed ACL chain |
| p2panda | 0.8.2 2026-11-25: active, Rust | Group encryption, iroh networking |
| iroh | 1.6.0 2026-12-02: active | P2P transport; browsers are relay-only |
| Hocuspocus | 4.9.0 2026-11-20: active, plaintext | Multi-doc socket server |
| yrs | 0.28.2 2026-11-19: active | `y-sync` crate stale (2023-11) |

## Unverified
- Tailscale WhoIs identity, `ts.net` certificates as the browser `wss` path, and whether Android's
  LAN restrictions spare tailnet traffic.
- `libtailscale` and iroh on Android and iOS. Wire compatibility between `yrs` 0.28 and `yjs` 13.6, and
  what Yjs 14 changes.
- The internals of Secsync and Jazz, and whether y-sweet encrypts.

## Mesh review findings (2026-12-05)

Second Fable pass at HEAD `7222c2f`. Read-only and nothing was run, so sections M2 to M4 are reasoning,
not a tested protocol. **Where this section disagrees with the sections above, it wins.**

### Recommendation
1. **Build a mesh-shaped protocol now, but not a mesh-first product.** M1's hub is one ordinary node
   speaking a peer-symmetric protocol of signed envelopes. Desktops, LAN discovery and iroh then add reach
   without a rewrite.
2. **Write our own envelope** and plug transports into it: WebSocket first, iroh core later. Copy
   p2panda's data model; don't depend on it yet.
3. **Sealed carriers are the E2EE relay** under another name.

### Amendments to the sections above
- "Either option needs an always-on node" is too strong. A third device that overlaps both can bridge
  them. It stays true for phones, which can't forward in the background.
- A relay-assigned `seq` and "accept a snapshot only at the head" both assume one ordering authority. A
  mesh has none, so snapshots carry a **frontier vector** instead.
- "Two handshakes" becomes **one summary** that works on plaintext and ciphertext alike. y-sync through
  `yrs::sync` drops to an optional shortcut between members.
- "Idempotent updates make loops die out" holds only for nodes that apply updates. Carriers never apply
  them, so deduplication needs an **envelope id** (the entry hash).
- **M1 can't reuse the `store.rs` schema as it is.** `doc_updates(seq, name, data)` has no author (see M5).

### M1. Library choice (registries, 2026-12-05)

| Option | Release | Fit | Verdict |
|---|---|---|---|
| iroh core | 1.6.0, 2026-12-02 | QUIC, dial by key, relays. LAN lookup is a separate crate (`iroh-mdns-address-lookup` 0.6.1). Android aarch64 and armv7 are listed. Browsers are relay-only, with no mDNS. | Mesh transport, later |
| iroh-gossip | 0.103.0, pre-1.0 | Epidemic broadcast trees per topic, for live fan-out | Optional, past about 6 neighbours |
| iroh-blobs | 0.105.0, pre-1.0 | BLAKE3 verified streaming; no provider lookup. Our asset keys are SHA-256. | Later, for large assets |
| iroh-docs | 0.101.0, 2026-06 | Its own key-value model with range reconciliation | No |
| p2panda | 0.8.2; "not yet stable for production" | Signed per-author logs for any CRDT, pruning, group encryption, built on iroh | Copy the model; spike before depending on it |
| libp2p gossipsub | 0.57.1 / 0.50.1 | Pubsub for large open networks; native WebRTC is alpha | No |
| Own envelope | n/a | Runs over WebSocket in browsers and in Tauri's Rust; never decodes Yjs | **Yes, as the protocol** |

- **Mobile:** Android suspends sockets in the background, so shut the iroh endpoint down there and re-bind
  with the saved key. iOS isn't checked.
- **Browser:** a leaf, not a node. It keeps only its own outbox and a doc cache.

### M2. Envelope, gossip and anti-entropy
- **The envelope** is a signed log per (author, doc). The header holds the workspace tag, doc tag, key
  epoch, author key, seq, previous hash, payload hash, size and signature. The payload is a Yjs update,
  sealed or not. The entry id is its hash.
- **Per-author sequence vectors** are the summary peers exchange. Fable tested four summaries against
  ciphertext, partial replicas, compaction, gaps and restoring from backup, and only this one held up,
  under three rules:
  - **Contiguous only.** A vector entry means "I hold 1..n, or a snapshot covering them". Yjs parks an
    update whose dependencies are missing (`pendingStructs`), so a gap would hide content silently. Evict
    only entries a snapshot covers.
  - **Snapshots carry a frontier vector.** When two snapshots' frontiers can't be ordered, a member merges
    them and publishes one that covers both. A carrier keeps both until then. Only full-replica members
    compact.
  - **Each vector entry is `(seq, head hash)`.** A restored backup reuses sequence numbers, and a
    previous-hash mismatch reveals the fork. Peers keep both branches by hash and apply both. The device
    then re-issues its branch under a new log.
- **Finding what differs:** 24 bytes per doc (a 16-byte id plus an 8-byte vector hash). That is 24 KB for
  1,000 pages.
  - Two full replicas compare one root hash first. Past about 2,000 pages, they split the docs into 256
    buckets by id prefix.
  - The smaller side sends its list: a phone with 50 pinned pages sends 1.2 KB.
  - No Merkle tree or range-reconciliation library is needed at this size.
- **Loops and amplification:** forward an entry only on first receipt and never back to its sender, and
  deduplicate by entry hash. Push eagerly up to about 6 neighbours. Beyond that, send `Have(hash)` and let
  peers pull. Awareness is never stored, has a hop limit, and is dropped first.
- **Phones:** reconcile when the app comes to the foreground, not on a timer. On metered links, sync only
  pinned pages and the index, fetch blobs on Wi-Fi, batch typing to one entry per 1-2 s, and don't forward
  for others.

### M3. Partial replication
- **Every node keeps** the membership log and the index doc.
- **Full replicas** (homeserver, desktops) pin every page and say so in the `devices` map.
- **Phones** keep pinned and recent pages under a byte cap, evicted least-recently-used. Blobs follow their
  page.
- **Carriers** keep sealed data only under a grant, within a quota.
- **Asking for a page:** send `Want(doc, vector)` to a full replica. Only when none is reachable, flood the
  request two or three hops. No DHT.
- **A partial node never compacts.** Show "not yet on another device" until a full replica's vector covers
  the page.

### M4. Trust
- **Membership** is a signed chain rooted in the creator's key. The workspace id is a hash of that key, so
  it proves its own origin. Membership syncs first on every connect.
- **Every entry is signed over its whole header.** A forgery fails the signature or the member list; a
  replay is an entry already held. Signatures don't survive compaction: a snapshot rests on its maker's
  signature, and any writer can write anything.
- **Revocation** is a membership entry plus a new key epoch, flooded ahead of data. It isn't retroactive.
- **Carriers** hold a signed carry grant with a quota and an expiry. They can see the member key list,
  sizes, timing and a pseudonymous doc tag.
  - A carrier adds availability, never durability: it can withhold data or serve stale data.
- **Sybil and spam:** closed membership limits the number of identities. Every forwarder enforces a
  per-author rate cap and a maximum entry size. Strangers on a LAN see only salted workspace tags.

### M5. Build now (M1 changes)
- **Storage** is the item to build now. Add `entries` and `snapshots` tables keyed by author and
  sequence, and migrate each local doc to one signed snapshot. If this waits until anonymous logs have
  synced, the same change needs a coordinated migration on every device.
- **Device identity:** an Ed25519 key per install. It can later double as the iroh endpoint key.
- **Peer-symmetric messages:** `Hello`, `Summary`, `Want`, `Entries`, `Snapshot`, `Have`, `Awareness`,
  `Blob*`. The hub is a member that stays up and pins everything.
- **A transport trait:** a message stream plus an authenticated peer key.
- **A stable outer header**, so old nodes still forward what they can't parse.
- **Prerequisite updates:**
  - **#1:** the schema version also goes in `Hello` and in snapshots.
  - **#2 (index doc)** is more urgent, because peers diverge for days. Also move `assetRefs` and
    `pageLinks` out of it.
  - **#3 is confirmed:** `grantedHosts()` merges the synced plugins' hosts with the synced `allowedHosts`
    and sends them to the engine (`usePlugins.ts:75-99`).
  - **#4:** use the self-certifying workspace id.
  - **New #6:** `files` maps a path to a bare SHA-256 key (`assets.ts:26-30`). Add the size, so a fetch
    from an untrusted peer has a limit.

### M6. Verdict
- **Worth it:** users with no server whose devices overlap on a LAN or tailnet; poor or no internet (direct
  sync, fast blob transfer); a hub outage stops being an outage.
- **Not worth it:** a team with a homeserver gets the same result from the hub. Third-party carriers add
  little for a small team. Phone-to-phone proximity needs two native plugins for a rare case; skip it
  until someone asks.

### Unverified
- iroh-gossip's delivery guarantees (its docs page returned 404), and gossipsub's internals.
- That iroh's `EndpointId` is Ed25519, and whether iroh's mDNS crate announces it.
- iOS for every library; mDNS permissions on mobile; Nearby Connections and Multipeer.
