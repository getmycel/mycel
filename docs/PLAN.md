# Plan: Mycel — Typst-native, self-hosted Notion alternative

## Context
Notion, Affine and Anytype are Markdown-based and closed to deep extension: they have no real plugin system and no OpenCloud integration. The goal is a workspace app built on **Typst**, where existing Typst templates and packages work unchanged. It adds Notion-style features: sharing, live collaboration, comments, databases, tasks and backlinks. Plugins are **Typst packages plus an app SDK**, so `request(url)` works for embeddable plugins. OpenCloud is an **integration**, not the store: import, export and linking or embedding files via `/opencloud`. The app targets **desktop, web and mobile**.

The repo (`/home/snoozy/dev/git/me/wip-name-1`, to be renamed `mycel`) is empty, so this is greenfield.

### Decisions so far
- **Editor:** hybrid block editor that serializes to clean `.typ`, plus a split live preview and a **preview-only** mode.
- **Server:** our server is the source of truth, with real-time collaboration through CRDTs.
- **OpenCloud:** first-party integration for import, export, linked files and embedded files.
- **Features in scope:** databases and properties, backlinks and graph, tasks, comments and @mentions.
- **Plugins:**
  - Tier 1: Typst packages plus a virtual `@mycel/sdk` package.
  - Tier 2: Typst WASM plugins inside packages.
  - Tier 3: app extensions (TS UI and server hooks), later.
- **Templates:** existing Typst templates must work in the UI.
- **Auth:** generic OIDC.
- **Deployment:** self-hosted first, one org per install, with all data scoped by `workspace_id` so multi-tenancy stays possible later.

---

## Naming
- **Project:** Mycel, as in mycelium, the network that links everything.
- **GitHub org:** `getmycel` (with `usemycel` as a fallback). Both were free on 2026-11-29.
- **npm scope:** `@mycel/*` (`@mycel/editor`, `@mycel/ui`). The bare `mycel` npm package is a placeholder owned by someone else.
- **Crates:** `mycel-*` (`mycel-doc-model`, `mycel-world`, `mycel-engine-wasm`, `mycel-server`, `mycel-opencloud`). The bare `mycel` crate is taken.
- **Typst:** virtual SDK package `@mycel/sdk:0.1.0`, plugin manifest section `[tool.mycel]`.
- **Domain:** `getmycel.dev` was free (RDAP 404), and `mycel.md` probably free. Register them before announcing anything publicly.
- **Before going public:** do a trademark check (EUIPO/USPTO).

## Technology stack

| Layer | Choice | Why |
|---|---|---|
| Typst engine | `typst` crates in Rust, with our own `World` implementation | Full control over packages, fonts and the virtual SDK. typst.ts serves as a reference. |
| Client engine runtime | The Rust core compiled to WASM (`wasm-bindgen`) in a **Web Worker** on web and mobile. On desktop Tauri, a **native Rust compile** behind the same `Engine` TS interface. | One interface and two backends. Native compile on desktop offsets WebKitGTK slowness on Linux. |
| Frontend | TypeScript + **Vue 3** (Composition API) + Vite + Pinia | User's choice. Official Tiptap Vue 3 bindings. |
| Block editor | ProseMirror via **Tiptap** (`@tiptap/vue-3`, with Vue node views for custom blocks) | Mature, extensible node schema, decent mobile support, proven CRDT binding |
| CRDT | **Yjs** (`y-prosemirror` on the client, `yrs` in the Rust server) | Battle-tested, and native in Rust on the server. Loro is the fallback if tree moves become painful. |
| Desktop + mobile shell | **Tauri 2** (Linux, macOS, Windows, Android, iOS) | One Vue UI and one shell for all platforms, Rust-native, small binaries. Fallback: if the milestone-0 spike shows WebKitGTK is too slow on Linux, swap the desktop shell to Electron with the same UI. GPUI was rejected because it would mean a second UI and a from-scratch editor. |
| Local store | Behind a `LocalStore` interface: IndexedDB on web (`y-indexeddb`), SQLite in Tauri (own `rusqlite` commands) | Offline-first, and reliable on iOS where IndexedDB can be evicted |
| Server | Rust, `axum` + `tokio` | Shares the doc-model and Typst crates for export, publishing and indexing |
| Database | PostgreSQL (`sqlx`) | Data, permissions and indexes. Full-text search via `tsvector` first, Tantivy later if needed. |
| Blobs | `object_store` crate (local FS, S3 or MinIO) | Assets, fonts, package cache, export artifacts |
| Real-time | WebSocket with the y-sync protocol, plus awareness for presence | Standard Yjs protocol |
| Auth | `openidconnect` crate; server sessions with an HTTP-only cookie on web and PKCE plus tokens in Tauri | Works with any OIDC provider (OpenCloud's IdP, Keycloak, Authentik) |
| Cache / pub-sub | `Cache` + `PubSub` traits. Default: in-process `moka` cache and tokio broadcast. **Optional Valkey or Redis** (`fred` crate) when `REDIS_URL` is set. | Caches resource-broker responses (`sdk.request`, OpenCloud metadata and thumbnails), rate-limits plugin HTTP and public pages, and fans out Yjs updates, presence and notifications across multiple server instances. Nothing durable lives in Redis: CRDT docs, snapshots, ACLs and comments stay in Postgres or object storage. |
| Jobs | Postgres-backed job table with tokio workers | Import, export, indexing and "keep updated" exports, without extra infrastructure |
| Deployment | Docker Compose: `server` (API, WebSocket and SPA in one), Postgres; optional profiles for `redis` (Valkey) and `minio`; example Caddy config | Minimal install is server + Postgres, and Redis is added when scaling out |

## Repo layout (Cargo workspace + Bun workspaces; crate dirs map to `mycel-<dir>` crate names)
```
crates/
  doc-model/        block schema, Typst serializer (blocks→.typ + span map), importer (.typ→blocks via typst-syntax, raw fallback)
  typst-world/      World impl: package cache/registry, fonts, virtual @mycel/sdk, resource cache, template introspection
  engine-wasm/      wasm-bindgen API: compile → SVG pages, PDF export, jump-from-click/cursor, list template params/functions
  server/           axum app: auth, workspaces, pages, sync, ACL, comments, indexing, resource proxy, publish
  integration-opencloud/  Graph/WebDAV client, token store, picker API, import/export jobs
apps/
  web/              Vue 3 SPA (also served by server)
  desktop-mobile/   Tauri 2 shell wrapping apps/web
packages/
  editor/           Tiptap extensions (blocks, function-blocks, embeds, mentions, tasks)
  ui/               shared components (preview pane, template gallery, arg forms, DB views)
  sdk-typst/        source of the virtual `@mycel/sdk` Typst package (.typ)
deploy/             docker-compose.yml, Caddyfile, .env.example
```

---

## Core designs

### 1. Document model and Typst round trip (`crates/doc-model`)
- **Block types:**
  - basic: paragraph, heading, bulleted/numbered list, quote, divider
  - richer: **task**, code, **math** (native Typst math), table, image, callout
  - special: **raw-typst**, **function-block** (package function + args + content body), **embed** (plugin or OpenCloud), page-link, mention
- **Document header:** a template import, the `#show: tpl.with(..args)` call, and document properties.
- **Serialization:** blocks become `.typ` deterministically. The serializer emits a **span map** from each block ID to its byte range, so a preview click maps back to a block through Typst's `jump_from_click`.
- **Import:** `.typ` is parsed into blocks with `typst-syntax`. Anything without a block equivalent becomes a raw-typst block, so imports are never lossy.
- **Shared implementation:** this one Rust crate runs on the client (WASM) and the server (export, publish, indexing).

### 2. Typst engine and `World` (`crates/typst-world`)
- **Incremental compile in the worker:**
  - the result is SVG per page for the preview
  - PDF export runs on demand
  - diagnostics map back to blocks
- **Packages:**
  - the server proxies and caches Typst Universe (`packages.typst.org`)
  - workspaces can upload private packages
  - clients cache packages for offline use
- **Fonts:** a server font store holds bundled defaults plus uploaded fonts, synced to clients.
- **Virtual `@mycel/sdk` package:**
  - `World::file()` intercepts reads under `@mycel/sdk`, such as `/http/<b64url>`, `/opencloud/<space>/<item>`, `/query/<hash>`, `/ctx/user` and `/ctx/page`.
  - Unknown resources return `status: "loading"`. The fetch is queued, and the doc recompiles when the data arrives.
  - SDK API (Typst): `request(url, ..opts)`, `opencloud.file(id)` and `opencloud.meta(id)`, `query(db, filter, sort)`, `page()`, `user()`, `now()`.
  - Every result has the shape `(status, json?, text?, bytes?, error?)`.
- **Resource broker:**
  - Clients fetch through `/api/resources`, which avoids CORS problems.
  - The server enforces plugin manifest permissions and injects credentials such as OpenCloud tokens, so packages never see secrets.
  - It uses the **viewer's** own access and caches with a TTL.
  - The resources a document used are **snapshotted** with it, so exports and published pages are reproducible, with an explicit refresh.

### 3. Existing templates in the UI
- **Template gallery:** built from each package's `[template]` section in `typst.toml` (thumbnail, entrypoint). "New from template" imports the starter file into blocks.
- **Options form:** generated from the template function's signature, parsed with typst-syntax to get parameter names and defaults. Content parameters get mini rich-text fields. An optional `[tool.mycel]` schema allows labels, types and enums.
- **Slash commands:** a package's exported functions are discovered automatically, such as `#slide`, `#theorem` or `#experience`, and offered as slash commands that insert function-blocks with arg forms.
- **Views:**
  - Edit view: blocks styled lightly from the template (fonts, colors).
  - Split view: the exact preview.
  - **Preview-only mode:** the exact output, with click-to-edit jumping to the block.
- **Compatibility gate:** a test suite compiles the top ~50 Universe templates through our World and round-trips their starter files.

### 4. Server data model (Postgres, every table has `workspace_id`)
- **Organization:** `workspaces`, `users` (OIDC `sub` + issuer), `members` (workspace role).
- **Pages and content:**
  - `pages`: tree via `parent_id` and fractional `position`, `kind` of page or database, and a `ydoc_id`.
  - `ydoc_updates` and `ydoc_snapshots`: CRDT storage with periodic compaction.
  - `assets`, `fonts`, `packages`.
- **Sharing:**
  - `acl_entries`: page, user or group or link, role. Roles are owner, full, editor, commenter and viewer. Entries inherit down the page tree, and overrides are allowed.
  - `share_links`: token, role, expiry, optional password.
  - `published_pages`.
- **Comments and notifications:** `comments` and `threads`, anchored with Yjs relative positions. `mentions` and `notifications`.
- **Derived index**, rebuilt by an indexer job that decodes a doc after each update:
  - `links` for backlinks and the graph
  - `tasks` (done, due, assignee, page)
  - `properties` (typed values per page)
  - `search_text`

### 5. Notion-like features
- **Databases:** a database page has a property schema (text, number, select, multi-select, date, person, relation, checkbox, URL). Its rows are pages with property values. Views (table, board, calendar, list) are saved configs with filter, sort and group. Views are **native Vue UI** in the app and are exported or rendered through `@mycel/sdk` `query()` plus a bundled Typst view package.
- **Tasks:** task blocks carry done, due and assignee. They are indexed server-side, and a global "My tasks" view plus `query("tasks")` in Typst are built on that index.
- **Backlinks and graph:** `[[page]]` and `@page` mentions feed the `links` index, which drives a backlinks panel and a graph view (a force-directed canvas).
- **Comments and mentions:** inline threads, page comments, @user notifications and resolve. They live in Postgres, not the CRDT.

### 6. Sharing and collaboration
- **Live editing:** presence and cursors via Yjs awareness. Offline edits merge when the client reconnects.
- **Access:** invite by user or email (pending invites resolve on first OIDC login), share links with a role, and **publish to web**. Publishing is server-side native Typst compilation to SVG pages, served on a public read-only route, with a cached snapshot of resources.
- **Enforcement:** the server checks the ACL on every sync connection and API call. Commenters and viewers get read-only sync.

### 7. Plugin system
- **Tier 1 (Typst package):** a plugin is a Typst package with a `[tool.mycel]` section in `typst.toml`:
  ```toml
  [tool.mycel]
  permissions = { http = ["api.github.com"], integrations = ["opencloud"] }
  [[tool.mycel.commands]]
  name = "github"; label = "GitHub repo card"; call = "repo-card"; args = [{ name = "name", type = "string" }]
  ```
  Installing a plugin shows the requested permissions for approval. Its commands show up in the slash menu.
- **Tier 2:** standard Typst WASM plugins bundled in packages need no extra work.
- **Tier 3 (later):** sandboxed TS extensions for interactive UI (iframe or worker with a postMessage API) and server hooks (likely WASM). Out of scope until after milestone 6.

### 8. OpenCloud integration (first-party, built as the reference integration)
- **Connect:** per user, through OIDC or OAuth against the OpenCloud instance. Tokens are stored encrypted. Multiple instances are supported.
- **`/opencloud` picker:** browses spaces and folders via the LibreGraph API and WebDAV. It inserts one of:
  - a **link chip**
  - a **preview embed** (thumbnail API, PDF or image)
  - an **include** that sends the file's bytes into the Typst compile, through `@mycel/sdk` `opencloud.file`
- **Stable references:** links store the space ID and item ID, not paths.
- **Access:** viewers without access see a "no access / request access" state. Optionally, an OpenCloud public link can be created at embed time.
- **Import:** `.typ` files (later `.md`) become pages, as a background job.
- **Export:** `.typ`, PDF or a zip with assets goes to a chosen folder, with an optional **"keep updated"** mode that re-exports on change, debounced.

### 9. Multi-file documents and workspace kinds (decided 2026-12-03)
Many templates split a document across files (`main.typ`, `introduction.typ`, `summary.typ`, `refs.bib`). Until now only `main.typ` was editable; the rest were opaque page files reachable through Files….

- **One document, a file rail inside the page.** The sidebar keeps one row per document (chapters are not tree rows). The page gets a collapsible **Files rail** beside the editor:
  - **Chapters:** the `.typ` files in the order `main.typ` `#include`s them, so it reads as a table of contents. `.typ` files nothing includes sit in a dimmed "Not included" group.
  - **`main.typ`** is marked as the entry (●). It is mostly setup (template, show rules, includes) and stays editable.
  - **Sources:** `.bib` (and later Hayagriva `.yml`) open in a source editor with a list of entries (`parseBibtex`, cited / uncited from the references work).
  - **Assets:** images and other files open as a preview; the Files… dialog's actions (add, download, delete, remove unused) move here.
  - Every `.typ` opens in the same block editor. Preview clicks and diagnostics resolve the span's file and open that chapter.
- **Model:** editable sources move out of the content-addressed assets into the page's Yjs doc: a `sources` map from project path to block content (`Y.XmlFragment`), or `Y.Text` for `.bib` and `.typ` files that don't round-trip. Binary files stay assets. The engine gets a call to set any file's source, not only `set_main`.
- **Later, after the rail:** a "Whole document" mode that stacks the chapters in include order, with thin file dividers, editable in one scroll.
- **Two workspace kinds,** picked with a switcher at the top of the sidebar:
  - **Mycel workspace:** what exists today. App storage (SQLite / IndexedDB, later the server), autosave, page hierarchy, sync, sharing, cross-page backlinks, starred and recent.
  - **Local folder:** the files on disk are the truth; Mycel keeps only a cache. The tree lists the **Typst projects** found in the folder (a folder with a `main.typ`, else a lone top-level `.typ`), each one document with its rail; it does not mirror every file. Save writes back to disk, and outside changes are watched and reloaded. No sharing. It looks different: folder icon, the path in the header, its own accent.
  - Opening a single `.typ` keeps following its references (`files.rs` `referenced_files`) and opens as a local workspace holding just that document.
  - Crossing between kinds is always an explicit copy: "Copy into a Mycel workspace…" and "Export to folder…". This replaces today's in-place "Move into workspace" and the "Open files" section.
  - Web: local folders need the File System Access API (Chromium). Other browsers don't offer the kind.

---

## Milestones
0. **Spikes to remove the main risks** (about 1–2 weeks):
   - (a) Typst compiles in a WASM worker with our World, a virtual `@mycel/sdk`, and async fetch then recompile.
   - (b) Tiptap ↔ `.typ` round trip, including a function-block and a template header.
   - (c) the Tauri 2 Android build runs the WASM worker.
  - (d) performance benchmark on Linux (WebKitGTK): typing latency in a 5k-block Tiptap doc, and preview refresh time with native compile versus WASM compile. This decides whether to keep Tauri on desktop or fall back to Electron.
1. **Local single-user editor (web + desktop):** blocks, serializer, live preview and preview-only mode, template gallery, options form, function slash commands, package and font caching, PDF export.
2. **Server foundation:** OIDC login, workspaces, page tree, Yjs sync and persistence, offline store, assets, Docker Compose.
3. **Collaboration and sharing:** presence, ACL roles and inheritance, invites, share links, comments, mentions, notifications, publish to web.
4. **Knowledge features:** indexer, backlinks and graph, tasks with a My Tasks view, databases with table, board, calendar and list views, search.
5. **Plugins:** the full `@mycel/sdk` (request, query, ctx), resource broker with permissions and snapshots, plugin install UI, example plugins (GitHub card, chart from URL).
6. **OpenCloud integration:** connect, picker, link, preview and include embeds, import, export, keep-updated.
7. **Mobile polish:** iOS and Android touch editing, preview-first reading, share sheet.

Later: tier-3 extensions, Typst HTML export for published pages, multi-tenant hosting.

## Verification
- **doc-model:** property tests for blocks → `.typ` → blocks round trips, plus golden tests for serializer output.
- **Template compatibility:** a CI job compiles the top ~50 Universe templates and their starter files through `typst-world`. Each must compile and round-trip without loss (raw blocks are allowed).
- **Engine:** a test confirms that a `request()` returning "loading" triggers a recompile with data, and that snapshots make PDF exports reproducible.
- **Server:** integration tests against Postgres (testcontainers) for the ACL inheritance matrix, share links, and indexer output (links, tasks, properties). Run the `Cache` and `PubSub` tests against both backends (in-process and Valkey). A two-server-instance test with Valkey checks that collaborators connected to different instances see each other's edits.
- **Collaboration:** Playwright with two browser contexts editing the same page: presence, merges, offline edit then reconnect.
- **End to end:**
  - `docker compose up` with Keycloak (or OpenCloud's IdP) plus a test OpenCloud
  - Playwright covers login, creating a page from a Universe template, a `/opencloud` embed, sharing a link, and publishing
- **Mobile:** Tauri Android emulator builds, driven via mobile-mcp: open a doc, edit a block, toggle preview-only.
