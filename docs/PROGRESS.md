# Progress log

A running handoff log. **Read this first when resuming work** (any agent, any day), then
`docs/PLAN.md` for the full design. Update it at the end of every work session: what
changed, what's next, and gotchas found.

## Current status (2026-12-01)

### nsh-vue 0.4.1 (2026-12-21, branch `nsh-vue-0.4`)

- **Done** (DEVLOG "nsh-vue 0.4.1"): nsh-vue is pinned to 0.4.1 (commit f173277) in `nsh.json`/`nsh.lock`, CI, the release workflow, `apps/desktop/README.md` and `PORT.md`. The one-item `v-for="x in [key]"`s that remade a component are `:key` on it now (`Workspace.vue`, `PaneFileView.vue`, `SourcePane.vue`, `FieldEdit.vue`). `v-if="x"` narrows `x` in its branch, so the `x?.` and `?? fallback` reads under one are plain reads; `SyncSection.vue` tests a `synced` computed for that.
- **Next:** the maintainer's machine has nsh 0.10.1 and nsh-vue 0.4.1. In the agent container `~/.nsh` belongs to another user (uid 1001), so nsh there needs `NSH_HOME` pointed at a writable copy. Optional, not done: fixture `*App.tsx` entries through `.nsh-vue/mount.tsx`, `useTemplateRef`, `<Teleport to="body">` for the toast stack's `Overlay`.
- **Watch out:** only a condition that is one name narrows (`v-if="user"`); `v-if="a?.b"` narrows nothing: test a computed. `:key` outside `v-for` is an error under `<Transition>`.

### App.vue as the entry (2026-12-19, branch `app-vue`)

- **Done** (DEVLOG "App.vue as the entry"): `App.vue` is the app's window; nsh-vue compiles it to `App.tsx` (git-ignored), which mounts it. The theme and the placement fix start in its plain `<script>` block, which runs before the mount.
- **Next:** merged as #41, and the architecture page is republished. Moving logic out of the `.vue` files into tested `.ts` modules goes on in branch `workspace-logic` (Workspace.vue first, then Editor.vue and SourceAtom.vue).
- **Watch out:** `App.tsx` is generated now: edit `App.vue`. A hand-written `App.tsx` beside it would make `App.vue` an ordinary component again.

### Logic out of the screens (2026-12-19, branch `workspace-logic`)

- **Done** (DEVLOG "Logic out of Workspace.vue"): four composables, in plain `.ts`, from `Workspace.vue`: `pages/noPage.ts` (blank, "No page open" or the starter), `pane/secondPane.ts` (the second pane's own page or mirror), `pane/paneFiles.ts` (each pane's Files tab) and `files/saveCommands.ts` (Save, Save As, Export to folder). Behaviour unchanged; `noPage` and `paneFiles` have unit tests.
- **Next:** `Editor.vue` (scroll reporting, link editing, the bubbles, the block handle, the column), then `SourceAtom.vue` (its look, its field, its picture). Unit tests for `secondPane` and the save commands.
- **Watch out:** keep the order the window's effects are made in (`startPanes` before the pane watches, the first pane's watch before `useSecondPane`'s). In a `.ts` file import from `"nsh-vue"`, not `"vue"`. Names destructured from a composable compile to `__unref(x)` in the template, which reads the same as `x.value`.

### nsh 0.10.1 and nsh-vue 0.2.0 (2026-12-18, branch `nsh-0.10`)

- **Done** (DEVLOG "nsh 0.10.1 and nsh-vue 0.2.0"): the toolchain is pinned to nsh 0.10.1 and nsh-vue 0.2.0 in `nsh.json`/`nsh.lock`, `nsh-core` in the crate, CI, the release workflow and `apps/desktop/README.md`. The block menu's arrows and Enter work again under 0.10.
- **Next:** install 0.10.1 and nsh-vue 0.2.0 on the dev machine once merged (`~/.nsh`, `~/.cargo/bin/nsh-vue`). nsh 0.10 still logs "a kept row is gone" 5 times in the headless suite (around `editor.test.tsx` "block shortcuts…" and "the empty line…"): another keyed list rebuilt with equal rows. Real window (`--target linux smoke.test.tsx`) passes but for "math editing works", which fails the same way on `main` with 0.9.0. nsh 0.10 now warns (debug builds only) "a signal was written in an effect / in a component body", 60 times over the suite: find where nsh-vue's output or our code writes a signal inside a run.
- **Watch out:** under 0.10 a keyed `Each` list must not be rebuilt with equal rows on every change (it loses its rows: "a kept row is gone"). Keep a list's options in a computed that follows the items alone.

### No page open (2026-12-14, merged as #34; launch 2026-12-18, branch `launch-no-page`)

- **Done** (DEVLOG "No page open"): once a window has shown a page, closing it with none in its place (deleting it, here or on another device) shows "No page open" with New page, not the starter. Save, Save As and Export are off then. While a page opens, the pane stays blank and the preview keeps the last page (`usePages().loading`).
- **Launch** (DEVLOG "No page open at launch"): a workspace with pages opens on "No page open" too, or on the page the last launch left; only an empty workspace opens on the starter. Pages that sync brings to a device that just joined replace the starter the same way. Until the page list (`store.listed`) and the remembered page (`startPanes`) are read, the first pane is blank.
- **Next:** close the second pane's own page when it is deleted elsewhere.
- **Watch out:** whatever takes a pane's preview session for its life (`previewFor`) holds it too (`holdPreview`/`releasePreview`): the preview pane goes while no page is open, and the last holder letting go disposes the session under the others.

### Desktop sync (2026-12-12, branch `desktop-sync`)

- **Done** (DEVLOG 2026-12-12 "Desktop sync"): the open workspace syncs through a self-hosted `mycel-server` (getmycel/mycel-server) with core's `mycel-sync` and `mycel-sync-client`. The Rust is in `ext/sync.rs` (device key, per-workspace config, the write hook in `Store::append`, applying other devices' entries, the connection thread) and `ext/sync_store.rs` (entries and snapshots in `sync_entries`/`sync_snapshots`, migration 4). The UI is the "Sync" section of workspace settings (`SyncSection.vue`), and a page another device changed opens again once typing pauses (`usePages`' `remoteChanged`).
- **Assets** (2026-12-13, branch `blob-sync`; core #11, server #5; DEVLOG "Assets sync"): images and fonts sync as blobs keyed by their asset key. `ext/sync_assets.rs` tracks which assets each document uses; the connection offers held ones and asks for missing ones every 2 s for documents that changed.
- **Library refresh** (2026-12-14, branch `library-refresh`; DEVLOG "Library refresh"): fonts and packages another device adds reach the library without reopening the workspace. `workspace::apply_remote` calls `library::reload` when the index changed, and a received blob the index uses (`Assets::used_by`) reloads it too, for a font whose bytes come after its entry. The preview compiles again when the library's fonts or packages change and its last compile had something unresolved (also when a font is added on this device).
- **Join in the switcher** (2026-12-18, branch `join-in-switcher`; DEVLOG "Join in the switcher"): joining a workspace another device syncs is "Join a synced workspace…" in the switcher (`JoinWorkspaceDialog.vue`, `store.joinWorkspace`), since it makes a new workspace; workspace settings only turn sync on or off for the open one. Both show the command the server's admin runs, with this device's key, to copy; once syncing, the id has a Copy button.
- **Next:** live merging into the open editor instead of reopening; snapshots to bound the log; collecting blobs nothing uses (core #13 adds `Outgoing::UseBlobs` for it).
- **Watch out:** the device key's seed sits in `meta`, unencrypted. Every open records what the log lacks (`catch_up`), which loads each document of a synced workspace once. A page's update waits (`applied = 0`) until the index names the page.

### Sync prerequisites (2026-12-12, merged as #30)

- **Done** (DEVLOG 2026-12-12 "Sync prerequisites"): the six client fixes of `docs/options/collaboration-sync.md` in `ext/mycel-native`: a schema version per document (`schema.rs`, `SCHEMA_VERSION`); index entries as maps per page and parent cycles repaired on read; plugins, allowed hosts, page links and linked files' paths on the device only (`device.rs`, `links`); documents named by workspace id (`names.rs`); whole-file writes merged in place; `files` entries with sizes. `upgrade.rs` migrates each workspace once.
- **Next:** core's `packages/store` (the web app's) needs the same layout before both apps share a workspace. The architecture page (`docs/architecture/mycel-architecture.html`) describes core's store; update and republish it when core follows. M5's storage (`entries`/`snapshots`, device keys) is the protocol work's.
- **Watch out:** a page holding a node type this Mycel lacks doesn't open (core's `to_typst` refuses it); it isn't damaged. A newer page or index is read-only, with the reason from `Pages.check`.

### Template patterns from the Typst 0.15 manual (2026-12-11, branch `template-patterns` here and in core)

- **Done:** plan items A12 and A14–A17 (templates the page defines, `#divider()`, heading and quote calls, method calls stay raw), bodyless web links and `#cite(<key>)` chips. Details and numbers in the DEVLOG.
- **To merge:** core's `template-patterns` first (in `mycel-core-dev`), then move `ext/mycel-native/Cargo.toml`'s core `rev` to the merge and merge this branch. Republish the architecture page from `main` after.
- **Also done:** A13: `#set document(..)` as front-matter fields (and the page name when the template gives none), and a `title` block for `#title()`, `#title[..]`.
- **Also done:** the workspace setting "Like the template" / "Mycel's own look" is gone from the desktop app for now: the editor always uses Mycel's fonts, sizes and colours, and headings keep the template's numbers. The stored `editorLook` (workspace settings, Rust and the store) is still there, unused. Follow and the outline no longer read the block editor while the Typst source hides it.
- **Next:** the figure node; grid, footnote and term lists after. The web app needs CSS for an empty title block (`is-document-title`, `data-document-title`).

### Preview and editor fixes (2026-12-11, on `main`)

- **Done** (10 commits, DEVLOG 2026-12-11 "Preview and editor fixes"):
  - The preview follows the editor's scroll each frame (NSH's `onScroll`).
  - A page compiles only when its inputs change.
  - The editor's blocks have room between them (`blockGap.ts`).
  - SAMK template pages open editable, and a page made from a template takes the template's title at once.
  - Block renders are cut at each layout page's own width (a template's appendix with the Contents rail open), and drawn at the screen's density.
  - A block keeps its render after it is opened and closed with Escape.
  - Clicking a block (a node selection) no longer reads its place as the document's start (`selection.ts`).
- **Core:** the jump that skipped table-of-contents copies is `3e2036c` on mycel-core branch
  `jump-skip-outline` (worktree `mycel-core-dev`), pushed, not merged. This checkout builds
  against it through the untracked `.cargo/config.toml` patch, which stays in place.
- **Next:** merge the core branch, then move `ext/mycel-native/Cargo.toml`'s core `rev` to the
  merged commit. Until then the app that CI builds lacks the ToC jump fix. None of the fixes were
  tried in the running app by the agent. The user saw the clipping, the crops and the jumps fixed.

### No Bun in the desktop repository (2026-12-11, branch `chore/no-bun` off `main`)

- **Done:** this repository builds with Cargo, nsh and curl only.
  - **Core** is three cargo git dependencies of `ext/mycel-native` (`mycel-world`,
    `mycel-doc-model`, `mycel-convert`), pinned to a commit on core's `main`. The `core/`
    submodule, `.gitmodules` and `scripts/core-link.ts` (the shared clone and its claim) are gone;
    AGENTS.md "Changing core, plugins or themes" has the `[patch]` for building against a clone.
  - **Plugins** moved out of core into getmycel/mycel-plugins (tag v0.1.0, with their history):
    a crate that builds every version into the app (`mycel_plugins::{specs, files}`, what
    `plugins.rs` did with `include_dir!` over `core/plugins`), and a `package.json` for the web
    app's catalog. Core keeps test copies in `examples/plugins/` (mycel-core#3).
  - **Themes** are getmycel/mycel-themes (tag v0.1.0): an NSH dependency (`nsh.json`),
    `import { THEME_FILES } from "mycel-themes"` in `themes.ts`; `themes/` is gone.
  - **Fonts:** `scripts/font-store.ts` became `scripts/fonts.sh` (bash, curl) with the list in
    `fonts/files.txt` and the index in `fonts/index.json` (byte-identical to the script's), notes
    in `fonts/README.md`. CI's cache key is `fonts/files.txt`.
  - **Removed:** `package.json`, `bun.lock`, Bun in CI and the release, Dependabot's bun entry
    (the file is gone), and `apps/site`, which moved to mycel-web.
- **Checked** with `bun`, `node` and `npm` shadowed by failing stubs on PATH: `nsh-vue check`,
  clippy, `nsh-vue test` (708 passed, 0 failed) and `nsh-vue package --target linux --format deb`
  (same files as 0.1.0's deb); `scripts/fonts.sh`
  refetched a deleted and a corrupted file and left a store identical to the old one.
- **Next:** merge mycel-core#3, then this and mycel-web's branch (`chore/shared-repos`). The AUR
  `mycel` PKGBUILD needs rework at the next release (no bun, no submodule, `scripts/fonts.sh`).
  `parity/parity.ts` is the one Bun tool left (a development check against yjs).

### NSH desktop app: released as Mycel 0.1.0 (2026-12-10, `port/nsh` merged in PR #24)

The desktop app is `apps/desktop` (Native Shell + nsh-vue) and replaced the Tauri desktop app. It took over the
Tauri app id `dev.getmycel.mycel` and opens the same `~/.local/share/dev.getmycel.mycel/mycel.sqlite` (no seed).
The Tauri shell (`apps/desktop-mobile`, kept for Android) was removed on 2026-12-11; Android will be the
NSH app's android target. The same day the web app (`apps/web`, `apps/web-host`,
`integrations/opencloud`) moved to `getmycel/mycel-web` with its history; the web sections below are
history, kept for reference. The font store is now `fonts/store/` at the root. The checklist is `apps/desktop/PARITY.md`;
its Decisions block records the choices (desktop only; function blocks with a body wait for nsh content node
views; one menu model; the contents rail left by default, with a Settings > Layout choice).

- **Released:** v0.1.0, Linux only (AppImage, `.deb`, `.rpm`, update archive, signed `latest.json`). The updater
  reads `releases/latest/download/latest.json`; the key is `~/.nsh/mycel-nsh.secret` (repo secret
  `NSH_UPDATE_KEY`, public key in `nsh.json`). Old Tauri releases and tags were deleted. getmycel.dev offers Linux
  only; its button and `/download/*` go to the GitHub release page.
- **Releasing:** raise `version` (and `build`) in `apps/desktop/nsh.json`, tag `v<version>` on main, push the tag
  to both remotes. `release.yml` makes a draft with the files; check them, then publish it as latest. v0.1.0's
  manifest job failed on an unmatched `bundles/*.zip` (fixed after the tag, abc7414); its `latest.json` was made
  locally with the same `nsh update-manifest` command and uploaded by hand.
- **CI:** the job "NSH app (check + tests)" (not required) took 27 minutes on a cold cache; it now stops at 45.
- **State:** PARITY.md has 186 done, 80 partial and 4 open (two deferred function blocks, "Whole document", the
  KDE/GNOME thumbnailer). `nsh-vue test` 779: 710 passed, 0 failed, 69 skipped; clippy `-D warnings` clean.
- **Toolchain:** nsh 0.10.1 and nsh-vue 0.2.0 (tag `v0.2.0`, commit e541e37; 0.9.0 and 0.1.4 until 2026-12-18). Compiled `.vue` output goes to
  `.nsh-vue/out/` (`nsh-vue.json`); TSX imports components from `#components`.
- **NSH 0.9 host bug, worked around:** a restored maximized window kept its content at the default size (the
  host skips a resize when the saved size equals the new one). `src/shell/windowPlacement.ts` rewrites the saved
  placement's size before mount. Reported upstream as longbridge/nsh#5532.
- **Next:** macOS and Windows builds (jobs are `if: false` in `release.yml`; Windows `utc_offset_seconds` falls
  back to 0, `details.rs`); Zotero in the native app; the gaps in PARITY (menu bar Alt peek, 11 smoke steps not
  ported, `read_dropped` reads any absolute path the UI hands it); hot reload of the outDir under `nsh-vue dev`
  not tried. Worktree `~/dev/git/mycel/mycel-nsh` and the `port/nsh*` branches can be removed.

### NSH port, lane R: native Rust (2026-12-09, branch `port/nsh-native`, merged into `port/nsh`)

- **Done:** every facade stub in `apps/nsh-spike/src/native/` calls Rust (`ext/mycel-native`). This pass added
  folder projects (`ext/project.rs`), import through `mycel-convert`, copy into workspace, Save As moving a page out
  to a file, export to folder, Rename in the Open files menu, and engines dropping the old workspace's library fonts
  on a switch, and lane B3's `engine.previewMain` (after merging `port/nsh`). A file beside a page is known (saved
  over without asking) only once the page took it from disk or wrote it. Details in `src/native/NATIVE_TODO.md`
  (signature changes, what is done) and the DEVLOG entry.
- **Checked:** clippy clean, `nsh-vue check`, `nsh-vue test` (550 passed after the merge). Nothing was tried by hand
  in the running app.
- **Next:** try folder projects, import and Save As by hand; folder import and file drops (lane A's `planImport` /
  `dropEntries` over `workspace.importPage`); the missing-files notice (`project.missingProjectFiles` is native);
  the header's rename; `.zip` import.

### Repository split: libraries to `mycel-core` (2026-12-09, branch `chore/split-core` off `main`, committed, not pushed)

- **Done:** the MIT/Apache libraries (`crates/{doc-model,convert,convert-wasm,typst-world,engine-wasm}`, `packages/*`, `sdk`, `plugins`, `examples`) are a new repository, `mycel-core`, extracted with their history (`git filter-repo`, 129 commits). They come back here as the `core/` submodule at the same paths under `core/`. Core is a Cargo workspace of its own (excluded here) and its packages are in this Bun workspace. Root scripts call core's. CI checks out the submodule and caches `core/target`. Core has its own CI, dependabot, `outside-prs.yml` (outside PRs are still closed), README, AGENTS.md and CONTRIBUTING.
- **Published:** [getmycel/mycel-core](https://github.com/getmycel/mycel-core) (public) has the history plus three signed-off commits (`d4b332b` setup, `ec32877` profile example, `fb5ff4a` `.ignore`); this branch pins `fb5ff4a`. The history's "Merge pull request #N" messages were rewritten to `getmycel/mycel#N` before the first push, so they link to the app's PRs. The local clone is `~/dev/git/mycel/mycel-core` (next to the app at `~/dev/git/mycel/mycel`) (remotes `origin` = GitHub, `home` = `git@git.snoozyman.eu:snoozyman/mycel-core.git`). The `home` mirror is private, like the app's (`gt repo create`; Gitea doesn't create a repository on push).
- **Checked:** core alone: clippy, `cargo test` (all pass), WASM build (engine the same size as `main`'s, 26,043,163 bytes) and the bun tests (186 + 48 + 65). The app with the submodule: clippy and tests of the Tauri crate (98), `bun run test` (all four packages, web 134), web build with vue-tsc, `embed.ts`, `csp.ts`, the plugin catalog in `dist/plugins/index.json`, the OpenCloud app's types, build and e2e, and `bun run smoke` on the dev server up to the pane-sync step that already fails on `main`. Not run: offline, the desktop self-test, an Android build. trail and graft don't index the submodule (run them from `core/`).
- **Next:** give core's `main` the same protection as the app's (required checks "Rust (clippy + tests)" and "Packages (WASM, tests)"); push this branch and let CI run; then the cut-over. Other branches don't touch core paths yet (checked 2026-12-09). Afterwards, republish the architecture page from `main`.

### Zotero (2026-12-09, branch `feat/zotero` off `main`, not committed)

- **Asked for:** Zotero integration: first the web API (api.zotero.org), then the local Zotero app as well.
- **Done:** "Add a source" (the `@` menu) has a third tab, **Zotero** (`editor/ZoteroPicker.vue`, `utils/zotero.ts`).
  - **The Zotero app (desktop):** the tab looks for it by itself and lists its libraries first, marked "(Zotero app)". It needs no key, only Zotero's Settings → Advanced → "Allow other applications on this computer to communicate with Zotero"; the tab says so when Zotero answers "Local API is not enabled", and says when Zotero isn't running (with "Try again").
    - **Why Rust makes the request:** Zotero drops requests that look like a browser's (a `Mozilla/` user agent or an `Origin` header) and sends no CORS headers (`server.js` in Zotero's source). So the webview can't call it, and the web app can't use it at all.
    - **The command:** `zotero_local_get` (`src-tauri/src/zotero.rs`, desktop only) sends a plain GET to `127.0.0.1:23119/api/` over a `TcpStream`; Zotero answers HTTP/1.0 and closes. It only takes `users/0/…` or `groups/<id>/…` paths with a URL-encoded query, so the webview can't reach other local endpoints or break the request line.
  - **zotero.org (connecting):** you paste an API key once. `GET /keys/current` gives the user and access, so no user ID field is needed.
  - **Libraries:** your own library, plus groups the key can read.
  - **The key:** it goes only in the `Zotero-API-Key` header and is stored in `localStorage` `mycel:zotero` on this device. The hint asks for a read-only key. "Disconnect" forgets it.
  - **Searching:** a live search (title, creator, year) over top-level items, 25 at a time. An empty search shows the newest edits. Notes and attachments are skipped. You tick works, and the ticks survive new searches.
  - **Entries:** each work's key is its Zotero `citationKey` when it's set and Typst can cite it (Better BibTeX pins), else Zotero's BibTeX key. `abstract`, `keywords`, `file` and `annote` are dropped. The app's export puts PDF paths on this computer in `file` and the user's notes in `annote`; neither belongs in a shared `.bib`. `urldate` stays: Typst prints it as "Accessed". The entry then goes through `pastedEntries`/`formatBibtex`, so it matches pasted BibTeX.
  - **Works already on the page:** a work whose key the page already has is marked "already on this page" and only cited, not appended again. `PageView.addSource` skips the append when nothing is new.
  - **Opening it:** "Add a source…" heads the `@` menu now (hint "New · BibTeX, DOI or Zotero"), but the first match stays highlighted, so Enter still cites it (`triggerMenuPlugin`'s new `first` argument, in core). **Ctrl/⌘+Alt+R** opens it at the caret (also in the palette and the shortcut list); cancelling leaves the text alone. Not in the Typst source editor.
  - **Citing:** every added or picked source is cited at the caret (or where `@query` was typed), one after another (`@a @b `), and also added to the bibliography file.
  - **Blocks clipped on the left (fixed, in core):** with a template whose cover background bleeds past the page edges (the SAMK template), the editor's relayout cut the left of figures and code blocks ("e 2." for "Kuva 2."). `editor_regions` measured the text area from every drawn item, cover included, so the left margin came out −30pt and the relayout drew at negative x, outside the page. It now measures the document's own content, clamped to the page (`own_area` in `typst-world/src/regions.rs`, with a test). Checked on the SAMK template: the left margin is 4cm again. The web app needs `bun run build:wasm` to pick it up.
  - **Core change:** on branch `feat/zotero` of the `core/` checkout (`trigger-menu.ts`, `reference-menu.ts`, `typst-world/src/regions.rs`), not committed. It has to be pushed to `mycel-core` before the app commits the new `core` pointer.
- **Checks:**
  - `test/zotero.test.ts` (mocked `fetch` and Tauri `invoke`).
  - **Rust tests:** for the path check and response parsing, plus an ignored test against a running Zotero (`cargo test -p mycel-app zotero -- --ignored`). It passed against Zotero 10.0.8 here, whose local API answers in the web API's shape (`meta.creatorSummary`, `include=bibtex`, `Total-Results`). Clippy is clean.
  - vue-tsc.
  - A smoke step, "Zotero works": `fetch` is answered in the page, so it needs no key or network. It covers connect, search, tick, add and cite, then picking the same work again, which only cites it. The full smoke passed three times, pane sync included. One other run died after the Zotero step with puppeteer `ProtocolError: DOM.describeNode timed out`, while another session's cargo build had the machine at 12 of 14 GB; that wasn't looked into.
  - The query shape was checked against Zotero's public test library (users/475425).
- **Known:**
  - The OpenCloud app's CSP blocks api.zotero.org, as it blocks doi.org. The tab shows "Couldn't reach zotero.org" there.
  - Not tried with a real zotero.org key, or on Android (zotero.org only there).
- **Next:** a synced collection (a Zotero collection → the page's `.bib`).

### Core plugins (2026-12-07, branch `plugins`, merged for v0.3.0)

- **Done:** `plugins/` uses Typst's `<name>/<version>/` layout; the catalog packs every version and lists the newest. New `@mycel/callouts:0.1.0` (note, tip, important, warning, caution; no fetches) and `@mycel/github-card:0.2.0` (adds `issue-card("owner/repo#N")` for issues and PRs). Samples use github-card 0.2.0; 0.1.0 stays served. See DEVLOG.
- **Open:** a link preview card was asked for but can't work yet: `request()` uses the browser's `fetch`, and arbitrary sites don't send CORS headers. Options: a CORS-enabled metadata API (third party), desktop-only fetching through Rust, or the server broker (Milestone 5). Waiting on a decision.

### Table blocks (2026-12-08, branch `t3/block-editing-missing-features` off `main`, in a pull request)

- **Asked for:** editing tables (and later other rendered calls) in Blocks mode instead of as Typst source.
- **Done:**
  - **Model:** a `table` block in `mycel-doc-model`, with `tableRow`, `tableCell` and `tableHeader`. Cells hold paragraphs. Attributes: `columns` is a count or the track sizes; `args` holds the other named arguments, verbatim; cells carry `colspan`/`rowspan`.
  - **Importer:** `import/table.rs` takes a `#table(..)` only when the serialized block gives the same table. Everything else stays a function block.
  - **Serializer:** writes one row per line, a span for every row, cell and cell paragraph, and pads short rows.
  - **Word and Markdown:** imported tables become table blocks through the same importer.
  - **Editor:** `packages/editor/src/table.ts` is Tiptap's table nodes with no column resizing. It adds the Table slash item. Its row and column commands keep `columns` in step.
  - **Opening old tables:** clicking a rendered `#table(..)` (a function block, or raw Typst from older imports) opens it as a table block when the importer can hold it, and as source otherwise.
  - **Menus:** the right-click menu has "Table…" (rows, columns, Header row, Delete table), and the block menu is off inside cells.
  - **Checks:** Rust round-trip tests (including render-identical ones with header, colspan and rowspan) and editor tests pass.
  - **In cells:** the `---` and `$$ ` input rules do nothing there (`outsideTableCells`); before this, `---` in a cell split the table in two. The empty-line hint is off in cells too.
  - **Smoke step:** "tables work". It covers the slash insert, Tab between cells, markers staying text, the source, and Table… → Insert column right. It passes in headless Chromium, and every later step passes up to the known pane-sync failure.
  - **Sizes:** the engine WASM is 26,043,027 bytes, 171 KB under the Cloudflare limit; this wasn't measured against a `main` build. The convert WASM is 1,043,051 bytes (414 KB gzipped), up from 854 KB because it now links the importer and Typst's parser.
- **Not checked yet:**
  - **By hand:** in the desktop app, and on the phone.
  - **Cell drag-selection under the editor zoom:** prosemirror-tables does it by pointer coordinates (see the zoom learning).
  - **OpenCloud e2e:** one check fails, ".mycel: the files list shows the bundled package as one row" (an empty rail). It looks like the document-rail change from `main`, but it wasn't run on a clean `main`.
- **Next:**
  - Figures: `#figure(table(..), caption: ..)` (Word's captioned tables, charged-ieee) still open as source. A figure block with an editable caption around a table or image would reuse `import/table.rs`.
  - `grid(..)` (the same shape as `table`).
  - Callouts.
  - Cell alignment and `table.hline()`.

### Theming (2026-12-08, branch `t3/start-theming` off `main`, not committed)

- **Done:** a theme system and a Settings dialog (Ctrl/⌘+,, the Mycel menu, the palette, desktop Edit menu).
  - Every theme is a JSON file in the repo's `themes/` (`themes/<name>.json`, or `themes/<family>/<name>.json` for a family; format in `themes/theme.schema.json`, notes in `themes/README.md`). `src/themes.ts` bundles them with `import.meta.glob`, `src/theme-files.ts` checks them, and the dev server watches the folder (`watchThemes` in `vite.config.ts`). `useTheme` applies the chosen one as properties on `<html>` before mount and keeps it in `mycel:theme`.
  - Themes: Mycel Light and Dark (unchanged, the default), and Catppuccin Latte, Frappé, Macchiato and Mocha with Mauve as the accent.
  - Choices: one fixed theme, or "Match system" with a theme picked for light and one for dark.
  - Rendered blocks invert by the theme's `--render-filter`, not by the OS.
  - "Dim preview pages in dark themes" (a Settings slider, Off to 50% in 5% steps, off by default; `previewDim` in `mycel:theme`, and the first on/off `dimPreview` reads as 15%): a black `::after` layer on each preview page (`--preview-dim`), not a `filter`, so the big page SVGs aren't re-rasterized on scroll. Clicks pass through; exports are untouched.
  - Latte's pastels are darkened in OKLCH to 4.5:1 (originals in `themes.ts` comments); the other flavours are the exact palette.
- **Checks:** `test/themes.test.ts` (contrast for every theme, `style.css` defaults match Mycel's themes, stored choices); `bun run test`, the web build, `csp.ts`, `embed.ts`, clippy on `mycel-app`. A new smoke step (Mycel ▾ → Settings…, Mocha, Typst source in its colours, Ctrl+,, back to Match system) passes; the run stops at the known pane-sync step. Every theme screenshotted with the OS set to the opposite scheme. Not run: the OpenCloud app's types, build and e2e (CI runs them). Not tried on desktop (WebKitGTK, the Edit menu item) or Android.
- **Known:** Mycel Light's inline-code colour (`#c4554d`) is 4.05:1 on the canvas, below 4.5. Left as a named exception in the test; changing it changes the default look.
- **Next:**
  - A Catppuccin accent choice (its ports offer all 14 colours; on-accent contrast fails for some in Latte).
  - The desktop window chrome and Android bars still follow the OS (Tauri `Window::set_theme`).
  - `/embed` stays on Mycel's themes following the system. A host-chosen theme needs an embed message.
  - Catppuccin's caret (Rosewater) and selection (Overlay 2 at 25%) aren't used: there are no caret or selection tokens yet.

### UX review, larger moves (2026-12-08, branch `feat/ux-review` off `main`, not committed)

- **Done:** all six larger items from Fable's review. Details and measurements in the DEVLOG.
  - **Document rail** (`pane/DocumentRail.vue`) with a Contents tab (the default) and a Files tab. The Files tab carries an "N unused" badge. A tab shows only when it has something, so a page with no files and fewer than two headings has no rail. The rail folds to a 36px strip of tab buttons. The old fold (`mycel:files-rail`) and width are kept. Someone who had hidden the contents (`mycel:contents` "0") starts on Files. When the editor side is under 520px wide (two panes), the rail shows folded without changing the saved fold; opening it there lasts until the side widens again.
  - **Strips:** each side of a pane has a strip on top.
    - The editor's holds the labelled `Blocks | Typst` switch (`pane/SourceSwitch.vue`), which replaces the header's `</>`, and the editor zoom.
    - The preview's holds Follow and the preview zoom.
    - The floating zoom bars are gone.
  - **Typst cue:** a 2px rule 12px before every rendered block, and on hover a "Typst · click to edit" tag above it. CSS only. Inline math has no cue.
  - **Follow:** with Follow on (the default, `mycel:preview-follow`), a pause in the editor's scrolling lines the preview up with the block at the editor's top.
    - `cursor` and `cursorJumped` carry an echoed `align: {offset, seq}`; only the newest answer counts.
    - A preview click revealing its block doesn't make the preview follow back.
  - **Command palette** (Ctrl/⌘+P, `dialogs/CommandPalette.vue`): the `PALETTE` list in `commands.ts`, now with view modes, source mode, new page, the sidebar and split. Once something is typed it lists pages too.
- **Checks:**
  - Smoke with the pane-sync step skipped: all steps pass, including new steps for the cue, the switch, Follow and the palette.
  - Also passing: `bun run test`, the web build, `csp.ts`, `embed.ts`, and the OpenCloud types, build and e2e.
  - Follow was checked by a script: the preview tracks the editor, stays put with Follow off and after a preview click.
  - Not tried on desktop (WebKitGTK) or Android.
- **Next:** the mode per pane in the editor strip (the review's "per-pane memory"). The source editor could follow too (it has no blocks to probe). On phones the strips are 44px tall (touch targets), so they could be compacted there.

### UX review, quick wins (2026-12-08, merged in PR #5)

- **Done:**
  - A failed compile no longer reads as "Compiled in N ms". The header shows a red "N errors" chip; a click goes to the first error's block (or says its message). "Compiling…" appears once a compile takes 300 ms. The preview pins its errors at the top with "Showing the last version that compiled".
  - A one-line `//` comment is a small muted aside; longer comments stay a tinted note (`rawDisplay` kind `note`).
  - Citation chips have no side padding (no gap before punctuation).
  - The files rail's "Document" heading is for screen readers only, and dimming applies to rows, not headings.
  - The selected view mode is a quiet fill, not the accent.
  - The second-pane button is "Open to the side", with its own icon.
  - Recent shows only past 8 pages.
  - A zoom remembered from a wider layout fits a narrower preview.
  - The empty line holding the caret hints "Type / for blocks, # for Typst functions" (`EmptyLineHint`).
- **Fixed along the way:** compile results (heading looks, renders, diagnostics, references, page links) dispatched between a key that moved the selection and ProseMirror's `selectionchange` wrote the old selection back, so a Shift+Home could be lost. They now read the pending selection first (`dispatchMeta` in `packages/editor/src/view-meta.ts`). That was the format-bubble and link-bubble smoke flake.
- **Next:** the review's larger moves, now done on `feat/ux-review` (section above).
- **Smoke test:** with the selection fix, the link-bubble and "Format text" bubble steps (listed under Known issues) stopped failing: 47 of 47 steps in 4 of 4 runs with the pane-sync step skipped. "Both panes edit one Y.Doc" still times out every run.

### Source editor (2026-12-07, branch `feat/source-editor`; parts 1 and 2 committed, not merged)

- **Done (part 1, whole-page mode):** a pane shows its block document as Typst in CodeMirror 6 (header `</>` button, Ctrl+Alt+S), next to the live preview. The text compiles as typed; after a pause it is parsed into blocks (only the changed top-level blocks and doc attrs, rebased over edits made elsewhere). Engine-parser highlighting, error underlines, preview click → caret. Blocks are compared without ids or default attrs (`comparableBlocks`), so a sync replaces only the edited block; doc attrs the source doesn't hold (the default template's options) are kept; a sync can't land on another page after a switch. Decision record: `docs/options/source-editor.md`. See DEVLOG.
- **Done (part 2):** the block editor's math and raw Typst fields are small CodeMirror editors with the same engine highlighting. The host supplies the field (`SourceFieldHost` in `packages/editor`, the web app's `codeMirrorFields` in `apps/web/src/source/field.ts`); without one it is a plain textarea. The textarea-over-highlighted-copy overlay is gone. Works in the desktop app (WebKitGTK, checked by hand 2026-12-08). Not checked on Android; keeping the textarea on touch screens is a one-line switch.
- **Next:** checking part 2 on the phone. Also: caret → preview (Ctrl+Alt+P) in source mode, autocomplete (`typst_ide::autocomplete`), remembering the mode per pane, and a smoke step.

### Context menus (2026-12-06)

- **Done:** right-click on a sidebar page or Local files row opens its "⋯" menu at the pointer (`ActionMenu.openAt`). Right-click in the document opens `EditorContextMenu`: clipboard, Format…, Insert block below…, Turn into…, Duplicate and Delete block (`packages/editor/src/block-actions.ts`). Shift+right-click keeps the browser's menu. Details in the DEVLOG.
- **Touch (same day):** Android's selection bar gets "Format…" and "Block…" (`MainActivity.kt`), a ⋮⋮ block handle on touch screens, and the format bubble is replaced by the menu there (Colour…, Link…, Edit/Remove link). Works on the phone.
- **Starred, Recent and folder documents** got right-click menus too (same day).

### Local workspaces (2026-12-06)

- **Done:** a device holds several workspaces (`WorkspaceRegistry`, Yjs doc `mycel-workspaces`; ids, names, document-name prefixes). The first keeps the old document names (prefix `""`), so nothing migrates. The sidebar switcher lists, creates and switches them (reload); the cog at the bottom of the sidebar, beside the "Mycel" app menu (moved there from the header 2026-12-06), opens Workspace settings, which holds the name and the editor look: "Like the template" or "Mycel's own look". Per-workspace localStorage keys go through `workspaceKey()`. Assets are shared; collection keeps other workspaces' keys. Details in the DEVLOG.
- **Done 2026-12-06:** deleting a workspace (Workspace settings → "Delete workspace…", offered only when there's more than one; see the DEVLOG).
- **Switcher groups (2026-12-07):** "Workspaces" and "On this device" (Open files, folders) with their own icons and the `--disk` colour; "Local files" is now "Open files". See the DEVLOG.
- **Next:** the save state under the title ("Saved" vs "Unsaved · Ctrl+S"); the desktop native menu; when the server arrives (Milestone 2), the registry entry's id becomes the server `workspace_id`.

### Importing .docx and Markdown (2026-12-06, merged; Word report fixes 2026-12-12 on core branch `fix/docx-word-report`, not merged)

- **What:** `crates/convert` (`mycel-convert`) turns `.docx` and Markdown into blocks plus their files; `crates/convert-wasm` wraps it as its own WASM (`packages/engine/pkg-convert/`, 854 KB / 348 KB gzip in the web build, built by `bun run build:wasm`), loaded on first use through `convertDocument` in `@mycel/engine`. The engine WASM doesn't grow.
- **Web:** `convertImports` (`apps/web/src/utils/convertImports.ts`) swaps the document for a `.typ` entry before `planImport`, only when the import has no `.typ`. The chooser accepts `.docx`, `.md`, `.markdown`; the notice lists what was left out.
- **Desktop:** Import offers the formats (`file_open_dialog` with `forImport`); `Opened.convert` hands the bytes over; such a file is always a copy, never linked (also when opened from outside).
- **Checks:** 24 cargo tests (pandoc and LibreOffice `.docx` and Markdown fixtures, each compiled with `mycel-world`), `packages/engine/test/convert.test.ts` (the real WASM), `apps/web/test/convert-imports.test.ts`, a `files.rs` test. **Not tried in the running app yet** (web or desktop), and no Google Docs `.docx` among the fixtures. A Word 365 report was checked against Word's PDF on 2026-12-12 (DEVLOG): 27 pages, 8 of 25 page starts match; header text, tables (widths, margins, alignment, size, indent), tabs in a line and caption separators come over; captioned tables open as tables. The thesis template still pages as before.
- **Next:** try both apps by hand (the desktop app has File ▸ Import; core #6 is merged untried, #7 adds footnotes, text boxes and body page counts), then move the pin; heading spacing against Word (lone empty paragraphs); a Google Docs fixture; OpenCloud's app opening `.docx` (convert in `/embed`, save as `.typ`); `.odt`/HTML on the same crate.
- **Markdown images:** a local image whose file didn't come with the import (a `.md` picked alone in a browser) becomes `_[alt]_` and a note, instead of an `#image` that stops the whole page compiling. The web passes the import's other files as `present`; desktop reads `references` next to the `.md` (`readNextTo`) and converts again if any are missing.
- **Word documents with structure:** numbered headings (`#set heading(numbering: "1.1")`, unnumbered ones as `#heading(numbering: none)`), tables of contents as `#outline`, `SEQ` captions as `#figure`s paired with their image or table. Tried on a real university thesis template (see DEVLOG); it compiles with the plain `typst` CLI.
- **The look comes along:** a `.docx` converts with a `template.typ` (`docx/template.rs`) that holds page setup, body text and spacing, heading styles and numbering, captions, list indent and the page number. Earlier sections that differ (a cover) get `#set page(..)` where they start. It matched LibreOffice's render of the thesis template page for page, apart from the cover. The cover now matches too: header and footer pictures (logo, colour bar), centred paragraphs as `#align`, runs of empty paragraphs as `#v(..)`, grey placeholder text. Leading tabs indent to the tab stop (`#pad`), a paragraph's own spacing goes in its wrapper (`#set par`), and heading numbers reach the heading's indent. Paging matches too (18 pages, each starting where LibreOffice's does): space before a heading after a break, and a lone empty paragraph at a page's top, become `#v`; heading gaps include the line spacing; a header taller than the top margin moves the text down (`Margin.height`). Tabs in a line (`#tab`) and the cover title's 24pt line came over on 2026-12-12. Footnotes, text boxes and body page counts on core PR #7.
- **Architecture page:** updated in the branch (layers, "Other formats", a recipe); republish it to the artifact URL once this is merged.

### Template sweep and plan (2026-12-04)

- **What:** every Typst Universe template (937) was run through the engine and the web app. The prioritised plan is in `docs/template-compat-plan.md`, and the DEVLOG entry has the numbers and tools.
- **Done 2026-12-04:** A1 (settle loops go on while they make progress; 28 templates render) and A2 (`ownsLayout`: no default template around self-templated pages; the `mycel-plain` fix). See the DEVLOG. A3 with B1 and B2 (template preamble: header 40% → 77%; the Setup box; no crops for setup blocks) and the `.mycel` import thumbnail fix: see the DEVLOG. A5 (starter files: 7 file-not-found starters clean). B3 and B4 (2026-12-05: whole pages as page cards, column-width crops; 2026-12-06: column blocks re-laid out at full width): see the DEVLOG. A7 (2026-12-05: a comment no longer merges into the statement below it; no template regressed). A6 steps 1–2 (2026-12-05: font aliases and 23 free families; banners 391 → 222). A4 module imports, closures and the `documentclass` family (2026-12-05/06: headers 715 → 750 → 785 → 812; comments in header arguments now kept).
- **Next:** A6 step 3 (CJK fonts: 120 of the 222 remaining banners; tens of MB each, needs a decision on bundling) and the rest of A4 (setup calls before the show; options for submodule template functions).
- **Measure** each change by re-running the sweep, which resumes. The commands are at the top of the plan.

### OpenCloud app (2026-12-03, Mycel bundled; tested against a stand-in, not yet in a real OpenCloud)

- **What:** open and edit `.typ` and `.mycel` files from OpenCloud in Mycel. `integrations/opencloud` is an OpenCloud
  web app (`web-app-mycel`, app id `mycel`, built with Bun + `@opencloud-eu/extension-sdk`, outside the Bun
  workspace). It frames Mycel's new `/embed` page. **The app ships Mycel itself** (`dist/editor/`, about
  46 MB: engine 26 MB, fonts 21 MB), so no Mycel host is needed; `config.url` in `apps.yaml` frames a hosted
  Mycel instead. OpenCloud's `AppWrapper`
  loads and saves the file (ETags, autosave); the two sides exchange text over `postMessage`
  (`apps/web/src/embed.ts` documents the protocol; `useEmbedHost.ts` is the Mycel side).
  This is the reverse of PLAN §8 (an `/opencloud` picker inside Mycel), which is still to do and needs the server.
- **Embed mode** (`embedded`, from the path): in-memory stores, no service worker, no remembered layout or last
  page, no sidebar or workspace menu; Save and Ctrl+S go to the host; a read-only file opens in Preview with
  a non-editable editor. Opening a file and closing it sends no change (the untouched import's serialization
  is the baseline).
- **Bundled build:** `apps/web` `bun run build:embed` (Vite mode `embed`: base `./`, only `embed.html`, no
  service worker, → `dist-embed/`). Fonts and the font store go through `appUrl()` (`src/app-url.ts`), which
  resolves against the build root in that mode and `/` otherwise. The opencloud `bun run build` runs it and
  copies it to `dist/editor/` (`scripts/copy-editor.ts`); `App.vue` frames `../editor/embed.html` relative to
  its own module. The editor then runs on **OpenCloud's origin**, so `request()` refuses the app's own host
  (loopback excepted, for dev) and `directFetcher` sends `credentials: "omit"`.
- **CSP:** OpenCloud's default CSP lacks `'wasm-unsafe-eval'`. `public/csp.yaml` adds it, plus `connect-src`
  `packages.typst.org` and `api.github.com` and `img-src packages.typst.org`; only OpenCloud's unreleased main
  branch merges app `csp.yaml` files (a list with globs in `PROXY_CSP_CONFIG_FILE_LOCATION`); 9.2.0, the
  latest release, takes one file, so admins add the sources to their own CSP file. One CSP covers all of OpenCloud's UI, so this
  loosens it everywhere. Other `request()` hosts need the admin's own CSP additions.
- **Headers (hosted mode):** `apps/web-host/_headers` gives `/embed` its own CSP (`frame-ancestors https: http://localhost:*`),
  detaching the `/*` one; checked with `wrangler dev` (one CSP on `/embed`, `/` still `'none'`, `/embed.html`
  → 307 `/embed`). The admin adds the host to `frame-src` (README).
- **Checks:** `(cd apps/web && bun run build && bun e2e/embed.ts)` frames the build from another origin and
  drives the protocol (13 checks pass; the host is same-site, so the frame shares the normal app's
  `localStorage`, and a seeded two-pane layout must not come back); `bun run smoke` and `bun run offline` pass.
  The engine-host fix wasn't run on the desktop native backend. `(cd integrations/opencloud && bun run build &&
  bun run test)` serves `dist/` under `/assets/apps/mycel/` with OpenCloud's default CSP + `csp.yaml` and a
  same-origin stand-in host page: open, compile, fonts, no change on open, edit + Ctrl+S, no CSP violation,
  no request outside the app folder (all pass). A second run without `csp.yaml` must show the engine refused
  (passes), which shows the test really applies the CSP.
- **Real OpenCloud 9.2.0 (2026-12-03):** installed in a self-hosted instance (apps folder + the sources added
  to the admin's `csp.yaml`, restart). The live CSP carries the additions; the app is in `config.json`; the
  `.wasm` is served as `application/wasm`. Framing the editor from a page on that origin and sending `load`:
  ready, the file shows, it compiles, no CSP messages. On a real network the "missing font: inter" notice shows
  for under 3 s while Inter downloads, then clears (follow-up: don't show it while a font fetch is pending).
- **OpenCloud editor, 2026-12-03:** a documents sidebar, New in the sidebar and the ⋯ menu, the start page after
  the open file is deleted, and auto-naming: after a save, a file still under an auto name gets its title's name
  (embed `title` / host `renamed`; see the DEVLOG). Deployed and live. **Next:** check in OpenCloud that a second
  save after an auto-rename works (if the MOVE changed the etag, it fails with 412).
- **OpenCloud, 2026-12-04:** the documents sidebar is gone from the OpenCloud app (it sends no `documents`); New Mycel
  document moved to OpenCloud's top-bar ⋮ menu with a file-name dialog (`newDocument.ts`). Built and e2e green;
  **not deployed or tried in real OpenCloud yet.**
- **Gotcha: restart OpenCloud after every app update.** Its web service reads app manifests only at startup,
  so `config.json` keeps naming the old `remoteEntry-<hash>.mjs` and browsers keep their cached build. Copy
  without `--delete`, then restart. A whole round of sidebar fixes on 2026-12-03 never reached the browser
  because of this.
- **Not verified:** the OpenCloud UI path itself (open from Files, save, read-only share, New menu) needs a
  logged-in user. Earlier plan for a disposable instance: run
  opencloud-eu/web-extensions' `docker-compose.yml` with `integrations/opencloud/dist` mounted at
  `/web/apps/mycel` and `PROXY_CSP_CONFIG_FILE_LOCATION` set, then check open/close leaves no new version,
  edit → save → reopen, a read-only share, and New → Typst document. Hosted mode: app.getmycel.dev
  is deployed with the new `_headers` (2026-12-05).
- **`.mycel` files (2026-12-03):** open and save in OpenCloud too. A second route, `mycel-bundle`
  (`/mycel/bundle/…`), loads them with `fileContentOptions: { responseType: 'arraybuffer' }`; the `mycel`
  extension and **New → Mycel document** point at it. The protocol gained `load { name, bytes }` and
  `changed { bytes }` (an `ArrayBuffer`). The embed unpacks with `unpackBundle` (files and packages become
  page files) and sends back `exportBundle` of the page on each compile or file change, or the original bytes
  while the main text matches the baseline and no file was edited. The wrapper's `isDirty` compares by
  identity, so `App.vue` swaps a byte-equal copy back for the loaded `ArrayBuffer`. An empty `.mycel` (New)
  opens as an empty page. Files added in the editor are saved with a `.mycel`. Gap: after the first edit to a
  chapter (not `main.typ`), later chapter edits reach the wrapper only with the next main-text compile or Ctrl+S.
  `bun run test` now also opens a `.mycel` with an SVG it uses, checks it compiles, sends no change on open, and
  that the bytes held at `save` are a zip with the edit, the SVG and `mycel.json`, and nothing changes after the save (all 15 + 2 checks pass); `apps/web`
  `e2e/embed.ts` (13) and unit tests (64) pass. Not tried in the real OpenCloud UI yet.
- **App drawer (2026-12-03):** an `appMenuItem` extension (signed-in users only) links to `/mycel`, a new
  `mycel-start` route (`src/Start.vue`): `.typ`/`.mycel` files from `webdav.search('(name:"*.typ" OR
  name:"*.mycel")')`, newest first, opened with `getEditorRouteOpts` on the matching editor route, plus
  "New Typst/Mycel document" buttons that `putFileContents` an empty `Untitled document[ (n)].<ext>`
  (`overwrite: false`, next name on 412) in the personal space and open it. Route names live in
  `src/routes.ts`. `useRouter` comes from web-pkg: `vue-router` isn't a shared module in the app build.
  Type-checked and built, synced to the self-hosted instance; **not tried logged in** (the search query
  syntax is the one OpenCloud's own search bar builds, unverified against this server's search service).
- **v1 limits:** a `.typ` opens alone (sibling `#include`s and images next to it in OpenCloud don't resolve,
  since `currentContent` is one string; use a `.mycel`); a save after an edit writes the whole re-serialized
  file; an image or file added to a `.typ` in the embed lives only in memory, so the saved `.typ` refers to a
  file OpenCloud doesn't have (next: refuse file additions for a `.typ`, or write them next to the document).
- **Fixed on the way:** (1) a render replaced while it was still fetching (fonts, packages) dropped what it fetched,
  and nothing compiled again, so a file opened into a fresh page showed "missing font: inter" until the next
  edit; `engine-host.ts` now re-renders the newest request in that case. (2) With two HTML entries the service
  worker's precache list named entry chunks that the build later dropped; the SW plugin now runs `enforce: "post"`.

### Android build

- Tauri Android release signing is configured in `apps/desktop-mobile/src-tauri/gen/android/app/build.gradle.kts`,
  inside the app module's `android { signingConfigs { ... } }` block.
- `keystore.properties` supplies `keyAlias`, `password`, and `storeFile`; `~/` paths expand to the
  current user's home directory.
- **Release key (2026-12-03):** a key just for Mycel, alias `mycel` (`~/.android/mycel-release.jks`, password beside it in `mycel-release.password`, both owner-only; SHA-256 `1C:54:AA:E7:…:A3:67:13`). CI signs with the same key from the `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD` secrets. Lose it and installed apps can't be updated: keep a backup outside this machine. Builds signed with the earlier key must be uninstalled before this one installs.
- The universal release manifest task validates the configuration:
  `./gradlew --project-dir apps/desktop-mobile/src-tauri/gen/android :app:processUniversalReleaseMainManifest`
- Full Gradle builds must be launched through `tauri android dev` or `tauri android build`;
  direct Android Studio/Gradle builds require Tauri's `.tauri/cli-options-server.json`.
- **Exports on Android (2026-12-03):** the webview ignored blob `<a download>` links, so nothing happened.
  `utils/download.ts` now calls `file_save_bytes` (`src-tauri/src/export.rs`, mobile only) in the Tauri
  mobile app: system save picker (`tauri-plugin-dialog`) → `content://` URI → written via `tauri-plugin-fs`.
  Clippy-clean for `aarch64-linux-android`; works on a phone (WebView 158).
  Cross-check without Gradle: `CC_aarch64_linux_android=$NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android24-clang cargo clippy -p mycel-app --target aarch64-linux-android -j 6 -- -D warnings`.
- **Folder pickers crash the Android app** (wry's `RustWebChromeClient.showFilePicker`: `intent.type!!`, null for a
  folder intent; same code up to wry 0.58.2). WebView 158 has `showDirectoryPicker`, so "Export to folder" showed up.
  All folder actions are now hidden in the Tauri mobile app (`canPickFolders()`, `useLocalFolders.supported`).
  Patching `gen/android/.../generated/RustWebChromeClient.kt` doesn't last: the build regenerates it.
- **Toasts:** every `notify()` message (saved, exported, imported, errors) also shows a toast at the top; tap to dismiss. The smoke test hides toasts (they catch clicks) except in its "toasts work" step.

Milestone 0 (spikes):

| Spike | Status | Notes |
|---|---|---|
| (a) Typst compile with our World, virtual `@mycel/sdk`, async fetch → recompile | ✅ done (native **and WASM in a Web Worker**) | `crates/typst-world`, `crates/engine-wasm`, `packages/engine`, `apps/web`. The browser demo recompiles in about 5–8 ms after an edit. |
| (b) Tiptap ↔ `.typ` round trip | ✅ done | `crates/doc-model` (Rust) and `packages/editor` (Tiptap schema). Rendering stays identical for ~96% of sampled Universe templates. |
| (c) Tauri 2 Android build runs the WASM worker | ✅ passed | Emulator x86_64 debug APK: editor + preview, compile ≈3 s incl. Universe package |
| (d) Typing latency at 5,000 blocks, WebKitGTK vs Chromium; native vs WASM compile | ✅ passed | See `docs/DEVLOG.md` |

### Done

- The repo was renamed from `wip-name-1` to `mycel`, with git initialized and the remote set to `git@github.com:getmycel/mycel.git`.

  - The GitHub *repo* doesn't exist yet; only the org does. Nothing is committed yet.

- Cargo workspace on Typst **0.15.1**, with workspace lints per rust-best-practices (`AGENTS.md`).

- `mycel-world`:

  - In-memory `World` with a project, packages (`.tar.gz` or individual files), embedded fonts, and `today`.
  - The virtual `@mycel/sdk:0.1.0` package (`sdk/lib.typ`) provides `request`, `request-bytes`, `current-page`, `current-user` and `when-ready`.
  - Missing resources and packages become `Request`s; the host resolves them and recompiles.
  - `Engine` turns a compile into SVG pages and diagnostics (file and byte range), and exports PDF.

- `examples/repo-card.typ` compiles the **unmodified `@preview/charged-ieee:0.1.4`** template together with a live GitHub API card:
  `cargo run -p mycel-world --release --example compile -- examples/repo-card.typ out.pdf`.
  Three passes: fetch the package, fetch the HTTP data, done. Warm passes take about 3–6 ms in release.

- `mycel-doc-model`:

  - **Block model** (`model.rs`) shaped like Tiptap JSON.
  - **Serializer** (`serialize.rs`): blocks → `.typ`, plus a span map from block to byte range.
  - **Importer** (`import.rs`): `.typ` → blocks, keeping unknown syntax as `rawTypst`/`rawInline`.
  - **Tests:** `tests/roundtrip.rs` has unit tests, a proptest (200k cases pass, `PROPTEST_CASES=…`) and *semantic* checks (it compiles both versions and compares the SVGs).
  - **Template gate:** `examples/templates.rs` does import → serialize → render-compare on Universe templates.
    - The 40 hand-picked templates all pass (`clear-iclr` is broken upstream).
    - A sample of 131 (every 7th of 917): about 121 of 126 compiling templates are identical. 5 don't compile even unmodified on Typst 0.15.

- `@mycel/editor` (Bun):

  - The Tiptap 3 schema in `packages/editor/src/schema.ts`: StarterKit, tasks, image, and the custom nodes `mathBlock`, `mathInline`, `rawTypst`, `rawInline` and `functionBlock`.
  - Global block attributes `id`/`tight`/`label`, and a doc attribute `template`.
  - `bun test` checks that every fixture passes ProseMirror `check()` and is preserved.
  - Tiptap's output JSON serializes to byte-identical `.typ` (cargo test `tiptap_output_should_serialize_like_the_original`).
  - Regenerate the fixtures with `bun run fixtures`.

- `mycel-engine-wasm` + `@mycel/engine`:

  - The wasm-bindgen API is `WasmEngine`, `blocksToTypst` and `typstToBlocks`. Results cross the boundary as JSON strings.
  - Built with `bun run build:wasm` (cargo profile `wasm`, then the wasm-bindgen CLI 0.2.130, which must match the crate's `=0.2.130` pin).
  - **Size:** 24 MB raw, about 6 MB brotli. Fonts are *not* embedded; they're loaded at runtime (`bun run fonts` copies the defaults).
  - `MycelEngine.compileSettled()` is the host loop: compile, fetch (deduplicated, in parallel), recompile, with an `onPass` callback for progressive preview.
  - `bun test` in `packages/engine`: 6 tests against the real WASM module.

- `apps/web` (Vue 3 + Vite 8 + Tiptap 3) demo:

  - The editor sits next to the live SVG preview, with Edit, Split and Preview modes.
  - The engine runs in a module worker. Compiles are debounced (120 ms), and stale results are dropped by sequence number.
  - Universe packages go through the Vite dev proxy at `/universe`.
  - The preview wrapper `main.typ` adds the checkbox rules from `preview-checkboxes.typ` (task lists without bullets) and includes `/doc.typ`, so the exported `.typ` stays clean.
  - Run `bun run dev`, then `bun run smoke` (puppeteer-core with `/usr/bin/chromium`: waits for the compile, types, checks the recompile, takes screenshots).
  - Measured: first compile about 1.1–1.6 s, including the template download and the GitHub request; after an edit, 5–8 ms.
  - Refactored to idiomatic Vue: `App.vue` is the app shell over focused composables (`useWorkspace`, `useLibrary`, `useSplitLayout`, `useOpenPages`, `useTemplateCatalog`, `useWorkspaceActions`) and renders one or two `components/pane/PageView.vue`, each with its own per-pane composables (`useDocumentSession`, `useEditorSession`, `useEngineClient`, `usePageFiles`, `useTemplateState`, `usePreviewJump`, `useBenchmark`) and engine; the UI lives in `src/components/{layout,editor,preview,page-tree,pane,templates,dialogs,ui}`; `Sidebar.vue` provides a typed page-tree context to recursive `TreeNode.vue`, and `AppDialogs.vue` owns the gallery/options/delete workflows.
  - First run creates two sample pages: "Welcome to Mycel" (`src/sample.typ`, default template) and an IEEE paper (`src/sample-ieee.typ`, used by the self-test).
  - Documents without a template compile with Mycel's default template (`src/default-template.typ`, Inter, editor-matching sizes and spacing); the editor's document CSS mirrors it. Its options (paper, text size, body/heading/code fonts, line height, justify, page and heading numbering, language) are edited with "Template options"; the editor follows the font, line height and justify options (`document-fonts.ts` loads the same font files) and stored in the `defaultTemplateArgs` doc attribute; the form's signature is hand-written in `src/default-template.ts`, so keep it in sync with the `.typ`.
  - Styling uses Tailwind CSS v4 (`@tailwindcss/vite`, CSS-first `@theme inline`, no config file). `style.css` keeps tokens, base layout, Tiptap/node-view CSS, preview paper, drag markers, dialog backdrops and forced-colors overrides.

- `docs/options/`: evaluated technology options.

  - Slint and GPUI were not adopted (see `slint.md`).
  - Native Shell (NSH) is a serious candidate after a working spike, but not adopted (see `nsh.md`).

### Decisions made during implementation

- Resource keys are the **hex-encoded JSON descriptor**, so each key is one valid Typst path segment. The paths are `/r/<kind>/<hex>` and `/r/<kind>-body/<hex>`.

- Errors that only mean "package is being downloaded" are hidden from diagnostics.

- **Tasks** serialize as `- [ ] text` / `- [x] text`, which is plain Typst text and portable. The Mycel preview can add `show "[ ]": …` rules for real checkboxes.

- The CRDT is the source of truth, not `.typ`. `.typ` is derived output, plus input for *import*.

  - Round trips must preserve **semantics**.
  - Normalizations are fine: empty paragraphs dropped, whitespace collapsed.

- **`tight`** block attribute: the source had a single newline after the block, not a blank line. In Typst that is *one paragraph* (`#edu(..)` + newline + text), so it must be preserved.

- **`label`** block attribute: `= Heading <intro>` and `$ … $ <eq>`.

- **`inline`** on a `functionBlock`: the body was on one line (`#align(right)[text]`) and must stay there, because multi-line bodies add whitespace.

- **Shorthands** (`~`, `--`, `...`) import as the characters they mean (no-break space, en dash, ellipsis). On export, literal `--`/`...` typed by the user get escaped, and a no-break space is written back as `~`.

- **Inline atoms carry marks** (`#link(..)[*#lorem(2)*]`).

- **List item bodies:** the first line stays inline (`- #lorem(10)` isn't a function block).

- **Code marks** combine with other marks (Tiptap's `code` normally excludes all marks).

- **Typst-flavoured typing shortcuts** in `@mycel/editor`, because Tiptap's defaults are Markdown:

  - `= `…`====== ` at the start of a paragraph → heading level 1–6 (Markdown `# ` still works).
  - `*x*` → bold and `_x_` → emphasis, as in Typst. In Markdown a single `*` means italic.
  - `+ ` → numbered list.
  - Text typed *without* the shortcut stays literal, and the export escapes it (`\==`). That's intended.

- Tiptap's `setContent` doesn't set document attributes. Set the `template` attribute with `tr.setDocAttribute`.

- `cargo tauri dev` builds debug, where Typst is ~10× slower (7.4 s vs 0.58 s cold at 5,000 blocks). Benchmark the native engine with `cargo tauri dev --release`.

- y-tiptap syncs only the document's content, not the doc node's attributes. Anything in `doc.attrs` must go through `DocAttrsSync` (or another Y type), or it's lost on reload.

- `mirrors.ctan.org` sometimes redirects to a mirror that answers with an HTML bot check and **status 200**. Check what you download; `scripts/font-store.ts` checks for a font signature.

- `indexedDB.deleteDatabase` waits until every connection to that database is closed. Await `OpenPage.close()` before `Workspace.remove()`.

- Keep values that go back into the ProseMirror doc (such as the `template` attribute) in `shallowRef`. A deep `ref` wraps them in proxies, and the next render's `postMessage` then throws `DataCloneError`.

- The web app pins TypeScript `~6.0.3` (Dependabot ignores major bumps there): `vue-tsc@3.3.14` deep-imports `typescript/lib/tsc`, which TypeScript 7 no longer exports. The other packages stay on `^7.0.2`.

- Tailwind's cascade layers lose to ProseMirror's unlayered `.ProseMirror-hideselection *` rule. The caret/selection override for focused node-view fields must stay outside `@layer`, or the source editor's caret is transparent.

- CodeMirror's injected styles are unlayered too, and its base theme says `display: flex !important` on `.cm-editor`. Layout for a CodeMirror field goes in its `EditorView.theme`, and its root's classes through `EditorView.editorAttributes` (CodeMirror rewrites the `class` attribute, so `classList.add` is lost).

- `bun run smoke` doesn't pass on `main` (seen 2026-12-07, same on `feat/source-editor`): the link-bubble step after Ctrl+K (line ~670) fails most runs, a timing race; and "Both panes edit one Y.Doc" (line ~1670) times out every run. The `[[` page-link step failed once. On `feat/source-editor` the "Format text" bubble step failed 3 of 11 runs (see the DEVLOG, part 2). The Import menu's `files` item became `typst` (fixed in smoke.ts on the branch).

Measurements and session notes live in `docs/DEVLOG.md`.

### Gotchas

- The Linux AppImage ships WebKitGTK 2.50 (Ubuntu 22.04's), older than a dev machine's. In 2.50 a transition on a popover with `position-try-fallbacks` spins the web process at 100% CPU. Test UI changes to menus and popovers on it (DEVLOG, 2026-12-06).

- In Typst markup, a method chain inside `#let` does **not** continue onto the next line. Wrap it in `{}`.
- `*`/`_` only toggle strong/emph at word boundaries (lexer `in_word`). Mid-word marks need `#strong[..]`.
- Balanced `[`/`]` in markup are text; an unbalanced `]` is an error.
- The dev machine has about 2 GB of free RAM while building, so use `-j 6`. A release build of typst takes about 2 minutes.
- **Memory:** OOM crashes the terminal (happened twice). Run the emulator headless inside a capped scope:
  `systemd-run --user --scope -p MemoryMax=8G -p MemorySwapMax=2G --unit=mycel-emu ~/Android/Sdk/emulator/emulator -avd Medium_Phone -no-window -gpu swiftshader_indirect -memory 2048 -cores 2 -no-snapshot-save -no-audio -no-boot-anim`
  (~5.3 GB idle, ~7.3 GB with the app; 4.5/6 GB caps were too low). Never build while it runs. The real Pixel 10a (arm64, adb wifi) needs `--target aarch64`.
- mobile-mcp addresses the emulator by AVD name (`Medium_Phone`), not `emulator-5554`.
- A first-boot LTE→Wi-Fi switch can fail the package fetch (`ERR_NETWORK_CHANGED`); relaunching the app fixes it.
- Fonts that a template names and the store lacks still only warn, and Typst falls back to another font. Add them to `scripts/font-store.ts`.
- Run `cargo tauri build`/`dev` from the repo root: the `beforeBuildCommand`/`beforeDevCommand` (`bun run --cwd apps/web …`) run in the directory the CLI starts in, and the CLI finds `apps/desktop-mobile/src-tauri/tauri.conf.json` on its own. To try the file association on Linux without a bundle: `cargo tauri build --no-bundle -- -j 6`, then a `.desktop` entry for `target/release/mycel-app %f`, a shared-mime-info XML for `*.mycel` in `~/.local/share/mime/packages/`, `update-mime-database`, `xdg-mime default`, and `kbuildsycoca6` on KDE (`xdg-mime`'s "qtpaths: command not found" is harmless).

### Known issues

- Default template (`apps/web/src/default-template.typ`, used when no template is chosen): keep its numbers in sync with the document CSS in `style.css`. Task lists drop their bullets only in Mycel's preview/PDF (`preview-checkboxes.typ`); exported `.typ` keeps portable `- [ ] text`.

- The Tailwind migration's vertical rhythm still differs from the pre-refactor screenshots; explicitly left as WIP for now (horizontal alignment is fixed).
- 5 sampled templates still render differently after the round trip: `chribel`, `dialtone-fax`, `ransom`, `simple-academic-cv`, `ufscholar`.
  - Reproduce with `cargo run -p mycel-doc-model --release --example templates -- <names>`, then diff `/tmp/mycel-<name>.orig.typ` against `/tmp/mycel-<name>.typ`.
- Comments *inside* function arguments are dropped on import. This is harmless for rendering.
- Multi-line arguments are reformatted onto one line.
- **Click-to-block while the document has errors:**
  - The preview shows the last good document, but `/doc.typ` in the world is already the newer, failing source.
  - Offsets resolve against the newer source, while the worker maps them with the last good render's spans, so a click can land on a neighbouring block.

## Next steps

Editor UX, in this order. Each part is shippable alone; tick it off here when done.

- [x] **A. Inline editors for math and raw Typst.** Done 2026-11-29 (`packages/editor/src/source-view.ts`). `mathBlock`, `mathInline`, `rawTypst`, `rawInline` are
  atoms with no way to edit them. Add framework-free DOM node views in `packages/editor` (show the
  source; click/Enter opens a textarea; Escape/blur/Mod-Enter commits via attrs; empty inline deletes).
  Input rules: `$x$` → `mathInline`, `$$ ` on an empty line → `mathBlock`.
- [x] **B. Slash menu.** Done 2026-11-29 (`packages/editor/src/slash.ts`; image item still missing, needs an upload/URL flow). `/` in an empty paragraph opens a filterable list (headings, lists, task list,
  quote, code, math, raw Typst, image, divider). Own small ProseMirror plugin + Vue popup in `apps/web`
  (no `@tiptap/suggestion` dependency unless it becomes painful).
- [x] **C. Function-block arguments.** Done 2026-11-29 (`packages/editor/src/function-view.ts`). The template's exported functions are in the slash menu since 2026-11-30 (Milestone 1 below). Node view header with editable `name`/`args` (`{ name, value }`,
  value is Typst code). Then template functions (from the imported template) in the slash menu.
  - **Source-first since 2026-12-02** (the form was clunky for `table(...)` and closures): clicking a *rendered* call without a body replaces the `functionBlock` with a `rawTypst` block holding `callSource(name, args)` (one line when short, else one argument per line) and opens its source editor; raw Typst serializes verbatim, so the layout typed is kept on export. Calls with a body still open the form. Block source editors (raw Typst, display math) keep the render above the textarea, push the source into the document 300 ms after typing pauses (the render follows), Escape restores the source the editor opened with, Tab indents, and the textarea grows by script where `field-sizing` is missing (WebKitGTK). Smoke step "rendered calls edit as source", screenshot `screenshots/source-edit.png`.
- [x] **D. Click-to-block in the preview.** Done 2026-11-30.
  - **Engine:** `Engine::jump_from_click` uses `typst-ide`, via `impl IdeWorld for MycelWorld`. It is exposed as `jumpFromClick` in WASM.
  - **Block lookup:** `blockAt(spans, offset)` in `@mycel/engine`.
  - **Editor:** `posAtPath`, `revealBlock`, `highlightBlock` and `RevealHighlight` in `@mycel/editor/src/reveal.ts`.
  - **Web app:** the preview click handler is in `App.vue`. Links open in a new tab, internal links scroll the preview, and preview-only mode switches to split.
  - **Still open:**
    - The caret goes to the clicked character: the block's source up to the click is aligned with its text by longest common subsequence (`textOffsetFromSource`). Inside atoms (math) the whole node is selected.
    - There is no editor → preview direction (`jump_from_cursor`).

Milestone 1 (local single-user editor), in this order:

- [x] **Template functions in the slash menu.** Done 2026-11-30.
  - **Engine:** `Engine::package_functions(spec)` (`crates/typst-world/src/inspect.rs`) lists the package's exported functions. Each comes with its parameters (kind, default as source text) and `///` docs.
  - **Loading:** a missing package returns requests, like `compile`. `MycelEngine.packageFunctions` fetches and retries.
  - **Slash menu:** `templateFunctionItem` inserts a call and adds the name to the template's import `items`.
  - Try it with `cargo run -p mycel-world --release --example inspect -- @preview/touying:0.6.1`.
- [x] **Template options form.** Done 2026-11-30 (`apps/web/src/TemplateOptions.vue`).
  - A native modal `<dialog>` with one field per named parameter of the template function. The default shows as help text.
  - Saving rewrites `.with(..)` and keeps positional args and unknown names.
  - Content options (`[...]`) are edited as text with Typst markup, using `unwrapContent`/`wrapContent` in `@mycel/editor`, which escape unpaired brackets. Other options are edited as Typst code.
  - Still open: a true mini rich-text editor (toolbar, Tiptap) for content options.
- [x] **PDF export button.** Done 2026-11-30. The worker transfers `engine.pdf()` bytes and the app downloads them as `document.pdf`. Checked by hand 2026-12-02 in the desktop app.
- [x] **Template gallery.** Done 2026-11-30 (`apps/web/src/TemplateGallery.vue`).
  - **Catalog:** the worker loads Universe's `index.json` (2.5 MB) once. `templateCatalog` keeps the newest version of each of ~920 template packages, and thumbnails come from `/preview/thumbnails/{name}-{version}-small.webp`.
  - **Starter:** `Engine::template_starter` reads `[template]` from `typst.toml`. The template directory's other files are copied to the project root next to `/doc.typ`, and the entrypoint is imported into blocks.
  - **Limits:**
    - The gallery shows 120 cards; search narrows the rest.
    - Choosing a template asks first when the editor isn't empty (a stacked modal, with focus on "Keep current document").
- [x] **Package caching.** Done 2026-11-30.
  - `cachedPackages(fetcher)` in `@mycel/engine` keeps `@preview` archives in the Cache API: versions are immutable, so a cached one is used as is.
  - After a reload the sample compiles in ~25 ms with no Universe requests (smoke test).
  - The default fonts come from the app's server and rely on the HTTP cache.
- [x] **Font store (self-hosted).** Done 2026-11-30.
  - **Engine:** an unknown font family becomes a `font` request, once per family; its warning is hidden while the font may still arrive.
  - **Host:** the loop fetches the family's files with `withFontStore(fetcher, "/fonts/store/")`.
  - **Store:** `bun run fonts` (`scripts/font-store.ts`) fills `apps/web/public/fonts/store/` from CTAN: TeX Gyre text and math families, 14 families, 5.9 MB, under the GUST Font License. Every index entry was checked against Typst's family names.
  - **Later:** the Mycel server serves the store instead. To grow the set, add families to the script.
- [x] **Native compile on Tauri desktop.** Done 2026-11-30.
  - **Interface:** `EngineCore` (`@mycel/engine`) is the async engine interface. `wasmCore()` runs in the worker; `nativeCore()` (`apps/web/src/native-host.ts`) calls the Tauri commands in `apps/desktop-mobile/src-tauri/src/engine.rs`.
  - **Host:** the message handling lives in `apps/web/src/engine-host.ts`, shared by the worker and the desktop main thread. `connect.ts` picks native on Tauri desktop; Android and iOS keep WASM. `?engine=wasm` forces the worker.
  - **IPC:** bytes travel as raw IPC bodies with percent-encoded headers. Commands run in `spawn_blocking`.
  - **Speed:** at 5,000 blocks in WebKitGTK, a release build compiles cold in 576 ms native vs 809 ms WASM, and warm in 459 vs 533 ms.
  - **Self-test:** `?selftest` (`apps/web/src/selftest.ts`) drives every engine message: import, render with fetches, jump, functions, PDF and new from template. The report goes to `apps/web/selftest-results.json`. It passes natively in the desktop app and as WASM in Chromium. Run it with `cargo tauri dev --release --config '{"build":{"devUrl":"http://localhost:5174/?selftest","beforeDevCommand":""}}'`.
  - **Checked by hand 2026-12-02:** PDF export works in the desktop app (WebKitGTK).

Single-user and offline polish (decided 2026-11-30: before Milestone 2's server), in this order:

- [x] **1. Local documents.** Done 2026-11-30.
  - **Storage:** pages are Yjs documents (`@mycel/store`) in IndexedDB, with an index document listing them, so Milestone 2 sync attaches a provider to the same data.
  - **Editor:**
    - The editor binds through Tiptap `Collaboration`. `DocAttrsSync` keeps the `template` header in the page's `attrs` map, because y-tiptap syncs content only.
    - Undo and redo are Yjs-based.
  - **App:**
    - A sidebar to create and switch pages, a title field to rename, and delete with confirmation.
    - Titles follow the template `title` or the first text until renamed.
    - The last page is remembered in `localStorage`.
    - "New from template" makes a new page.
    - The PDF is named after the page.
  - **Limits:**
    - Template changes aren't part of undo.
    - Tauri uses IndexedDB too; the plan's SQLite store is step 6.
    - On narrow screens the sidebar just stacks above the editor.
- [x] **1b. Outline-style sidebar with nested pages and folders.** Done 2026-11-30; asked for after step 1, inspired by getoutline.com.
  - **Store:** index entries carry `kind` (page or folder), `parentId`, a fractional `order` and `starred`. Operations: create inside, `move` with cycle checks, delete whole subtrees, `ancestors`, `recent`, `starred`.
  - **Sidebar** (`Sidebar.vue`, recursive `TreeNode.vue`):
    - New page, New folder, From template; Starred, Recent, and the page tree.
    - Disclosures, with expanded state per viewer; the open page's containers always expand.
    - Hover "+" (child page) and a "⋯" menu: new page or folder inside, rename inline, star, delete with a count of what's inside.
    - It collapses with Ctrl+\\.
  - **Header:** breadcrumbs, the view modes and a "⋯" page menu (Template options, Export PDF, star, Delete). It's a popover menu per the menu guide (`ActionMenu.vue`), with focusgroup and anchor-positioning fallbacks.
  - **Document:** a 46rem column with no separate title field: the page title comes from the content (the template `title`, else the first heading, else the first text). A new page starts with an empty `H1` holding the caret, with an "Untitled" placeholder. Renaming in the sidebar pins a name; an empty rename makes it follow the content again.
  - **Moving tree items:**
    - Drag with mouse or pen. The top or bottom quarter of a row means before or after; the middle means inside. The "Pages" heading means the top level.
    - A fixed marker line or an "inside" outline shows the spot; Esc cancels, and the sidebar scrolls near its edges.
    - The "⋯" menu's Move up, Move down and Move out of parent are the non-drag alternative (WCAG 2.5.7), and the touch path.
    - The status region announces the new position.
  - **Not done yet:**
    - Search.
    - Page icons.
    - The menu's keyboard fallback (no native focusgroup, e.g. WebKitGTK and Firefox) is untested.
- [x] **2. Works offline.** Done 2026-11-30. Test: `bun run offline` (production build, `vite preview`, then server stopped + offline).
  - **Service worker** (`apps/web/src/sw.ts`, web production builds only; not in dev or Tauri): `serviceWorker()` in `vite.config.ts` emits it as `/sw.js` with the build's files, `index.html`, the default fonts, the font-store index and Inter as its precache list. Shell files are cache-first, navigations network-first with the cached `index.html` as fallback, other font-store files cached on first use. A new build makes a new `mycel-shell-<hash>` cache; no `skipWaiting`, so it takes over once old tabs close.
  - **Catalog:** stale-while-revalidate in the engine host. The copy in the Cache API (`mycel-catalog-v1`) is posted at once (`refreshing`), then the network's. If the network fails, the final message is the copy with `savedAt`, and the gallery says it's the offline copy, retries on every open, and shows the letter placeholder for thumbnails that fail.
  - **States:** an "Offline" badge in the header (visual only), with "Offline. Edits are saved on this device." / "Back online." announced. A missing package offline says so ("isn't downloaded on this device yet, and you're offline"). "New from template" makes its page only once the starter loads, so a failed one leaves no empty page.
  - **Announcements:** one polite live region for the app (`useAnnouncer`, `.announcer` in `App.vue`). Errors, PDF export, tree moves and offline/online go there via `notify()`. The header's status line is no longer a live region, so "Compiled in N ms" isn't announced on every edit.
  - **Not done:** no "update available, reload" prompt; thumbnails aren't cached (cross-origin images would be opaque responses). Font-store files cached on first use (`mycel-fonts-v1`) aren't versioned, and the package cache has no size limit.
- [x] **3. Files and images.** Done 2026-11-30.
  - **Storage:** a page's other files (images, `.bib`, included chapters) are content-addressed assets (`@mycel/store` `AssetStore`: SHA-256 → bytes, IndexedDB `mycel-assets`), and the page's Yjs doc has a `files` map from project path (`assets/photo.png`, relative to the document) to asset key. Sync can later move the small map and upload each file once.
  - **Engine:** the UI sends the open page's files with a `files` message (replacing the previous page's); renders wait for it (`filesSet` in `engine-host.ts`). Template starters' files now come back in `imported.files` and are stored with the new page, so they **survive a reload** (before, they lived only in the engine).
  - **App:** `usePageFiles` (store, mirror to the engine, object URLs for the editor). Images: paste and drop (`ImageFiles` in `@mycel/editor`), and the slash menu's "Image" item (file chooser). The editor's `MycelImage` view shows project paths through `resolveImage`; a missing file shows its path.
  - **Import:** one "Import…" menu in the sidebar, one item per kind so the chooser offers only that kind ("Typst document, .mycel or .zip…", "Word document (.docx)…", "Markdown…", "Folder…"; `IMPORT_ACCEPT` in `projectFiles.ts`). The desktop File ▸ Import… dialog has the same kinds as file-type filters. Files or folders can also be dropped on the sidebar. Every import makes a new page, never replacing the open one. Picked files, folders, zips and drops all become `ImportEntry`s (`utils/projectFiles.ts`, `utils/dropEntries.ts`); zips are unpacked first (`expandZips`, 25 MB per file / 200 MB per zip), then `planImport` picks `main.typ`, else the only top-level `.typ`, keeps other files relative to it and leaves out `.git`, `__MACOSX`, hidden and >25 MB files. The page is named after the top folder (or the zip), else the main file. Files dropped anywhere else are refused (`useFileDropGuard`), so the browser never navigates away to show them.
  - **Export:** "Export .typ" in the page menu downloads `<title>.typ`, or `<title>.zip` with `main.typ` + the files when there are any (fflate). Importing that zip gives the page back.
  - **Later (decided 2026-11-30):** pasting Typst source as blocks belongs in step 4; a real "Open" that saves back to the file on disk (native dialog, `.typ` file association) in step 6.
  - **Tests:** store/editor/web unit tests; smoke steps for importing a folder, paste, drop, slash Image, zip export, reload, re-importing the exported zip, and dropping files on the sidebar; the self-test has an "image file" step (native engine too, not run natively yet).
  - **Not done:**
    - ~~Assets are never garbage-collected~~: done in 5b.
    - No UI for an image's alt text or width.
    - A pasted remote `<img>` without a file keeps its URL, which Typst can't load.
    - Importing a lone `.typ` that uses images finds none; pick its images with it, or import its folder or zip.
    - Chrome asks "Upload N files to this site?" for "Folder…"; dropping the folder or a zip avoids it.
    - Drop, file chooser and downloads are untested in WebKitGTK; `dragDropEnabled: false` is set so the Tauri window lets HTML5 drops through.
- [x] **4. Editing polish.** Done 2026-11-30.
  - **Formatting bubble** (`FormatBubble.vue`, `useFormatBubble`; state from `formatState` in `@mycel/editor/src/format.ts`): over selected text, a toolbar for bold, emphasis, underline, strike, code and Link (`aria-pressed`, roving tabindex via the new shared `useRovingToolbar`). Alt+F10 moves focus into it, Escape goes back. Hidden in code blocks and for node selections.
  - **Links:** Ctrl/⌘+K (`LinkShortcut`) or the Link button opens an address field in the bubble; with the caret in a link the bubble shows the URL (opens in a new tab), Edit and Remove. `applyLink` covers the whole link at the caret; `normalizeHref` adds `https://` to bare domains and `mailto:` to addresses; an empty address removes the link. Tiptap's link extension still refuses unsafe schemes.
  - **Diagnostics on blocks:** `locateDiagnostics(diagnostics, spans)` in `@mycel/engine` puts each `/doc.typ` diagnostic on the innermost block containing its start. `BlockDiagnostics` (`@mycel/editor/src/diagnostics.ts`) marks the block (red/amber bar) and shows the message under it as a non-editable note, mapped through edits until the next compile. Only settled compiles (no pending fetches) show them. The preview's error list has "Show in editor" for errors with a block (`usePreviewJump.reveal`).
  - **Paste Typst source as blocks** (decided in step 3): `TypstPaste` imports plain-text pastes that `looksLikeTypst` (heading/list/term markers, `#fn(`, `*bold*`, `$x$`, raw blocks, labels) through a new `parse` → `parsed` engine message (no page is made). Pastes with HTML or files keep ProseMirror's handling; Ctrl/⌘+Shift+V pastes plain text. The paste point is mapped through edits while the engine works; if the import fails the text goes in as is.
  - **Shortcut help:** Ctrl/⌘+/ or the page menu's "Keyboard shortcuts" opens `ShortcutsDialog.vue` (formatting, editing, Typst typing shortcuts, app keys).
  - **Tests:** `packages/editor/test/editing.test.ts` (decorations, link helpers, the paste heuristic), an engine test for `locateDiagnostics` on a real compile, and smoke steps for the bubble, Ctrl+K, the link bubble, Alt+F10, pasted Typst with its error on the block, "Show in editor", undo clearing it, and Ctrl+/.
  - **Not done:**
    - A pasted Typst document's template header (`#import` + `#show: tpl`) is dropped; only its blocks are inserted.
    - Diagnostics in the template header or in other files (packages, chapters) stay in the preview list only.
    - The bubble doesn't follow the selection on touch devices' native selection handles (untested), nor in WebKitGTK.
    - `looksLikeTypst` is a heuristic: prose with `*word*` or `$x$` is imported as markup (Shift pastes it plain).
- [x] **5. Preview polish.** Done 2026-11-30.
  - **Only changed pages:** `CompileOutput.page_keys` holds a 128-bit hash per page (`typst::utils::hash128(page)`, cheap because frames cache their hash). With `Engine::set_reuse_pages(true)` (on in WASM and in the Tauri state), a page whose key the previous successful compile returned comes back as an empty string. `MycelEngine.compile` fills it back from its cache, so `CompileOutput.pages` stays complete for every TS caller. The engine host sends `null` for pages whose key it posted last time (`postedKeys`); `useEngineClient` keeps a key → SVG cache from *every* ok message (even superseded ones, which keeps it in step with the host). `PreviewPane` keys its page elements by content key, so unchanged pages keep their DOM and aren't parsed again.
  - **Zoom** (`usePreviewZoom`, `PreviewZoomBar.vue`): Fit (the old layout: full width up to 720 px) or 25–400 % of the natural size. A sticky toolbar (−, level button that resets to Fit, +), Ctrl/⌘ +/−/0 with the preview focused (it's now focusable), Ctrl/⌘ + wheel or pinch around the pointer. The point under the pointer (or the pane's centre) stays put. Remembered in `localStorage` (`mycel.previewZoom`). The pane uses `items-center-safe`, so zoomed pages scroll instead of being cut off on the left.
  - **Editor → preview:** `Engine::jump_from_cursor(path, offset)` wraps `typst_ide::jump_from_cursor`, which only matches text leaves, so it walks up to 32 leaves forward (then back) for the nearest text. It resolves against **the sources of the last successful compile** (`document_sources`, a snapshot of the world's `Source`s), so it stays right while the document has errors. The editor sends `caretLocation` (block path down to the textblock + text before the caret); the host maps it with `cursorOffset` (innermost span on the path, LCS alignment `sourceOffsetFromText`, UTF-8 bytes). In split view the preview follows caret moves (not edits) when the caret leaves the visible area; Ctrl/⌘+Alt+P centres it and shows a fading ring (`.caret-marker`), opening split view from edit mode.
  - **Tests:** Rust (`tests/jump.rs`: cursor jump, nearest text, shown sources after a failing edit, page reuse), engine (page keys, `jumpFromCursor`, `sourceOffsetFromText`, `cursorOffset`), editor (`caretLocation`), self-test steps "jump from cursor" and "unchanged pages are not resent", smoke steps for Ctrl+Alt+P and zoom.
  - **Not done:**
    - Click-to-block (preview → editor) still resolves against the newest sources while the document has errors (known issue below); `jump_from_cursor`'s snapshot could fix it with a world wrapper for `typst_ide::jump_from_click`.
    - Following the caret skips edits; after typing, the preview catches up on the next caret move.
    - The marker sits at the start of the text run (`find_in_frame` matches the whole text leaf), not at the exact character.
    - The native self-test wasn't run (new Tauri command `engine_jump_from_cursor`); WebKitGTK untested.
- [x] **5b. Page files view and asset cleanup.** Done 2026-11-30 (asked for: deleting an image block left its file with the page, and asset bytes were never deleted).
  - **Engine:** `MycelWorld` records the project files a compile reads (`take_read_files`). `CompileOutput.files_read` lists them as sorted absolute paths, with `/main.typ` left out. The list is complete after incremental compiles, because comemo re-checks cached dependencies through the `World`. A read of a bundled package's file (`@ns/name:ver`, served from `/packages/<ns>/<name>/<ver>/…`) counts as a read of that project file (fixed 2026-12-03: `.mycel` package files showed "Not used"). The host sends them as `filesRead` (relative paths, without `/doc.typ`), and `useEngineClient.filesRead` keeps the last settled ok compile's set, or `null` while the document has errors.
  - **View** (since 2026-12-03 the files rail, `FilesRail.vue`, replaces this dialog): "Files…" in the page menu (`PageFilesDialog.vue`) listed each file with its path, a thumbnail for images, its size and whether it's used ("Used", "Not used", or "Unknown" while there are errors). Each file can be downloaded or deleted. "Add files…" stores files under `assets/` (`usePageFiles.addUploads`), and "Remove unused (N)" deletes the files the document doesn't read. Deleting asks first, and says so when the document still uses the file. Files are never deleted automatically when a block goes, because undo would bring back an image without its file.
  - **Store:** `AssetStore` gains `delete` and `keys`. The index document's `assetRefs` map (page id → asset keys) is kept current by `openPage` and dropped by `remove`. `Workspace.collectAssets(assets, keep)` deletes bytes no page refers to, after loading once any page that has no entry yet (pages saved before 5b). `usePageFiles.collect` runs collections one at a time and keeps keys that are being stored. It runs after files are removed and after a page is deleted.
  - **Tests:** Rust `tests/files.rs` (files read, including after an edit), store collection tests, the engine's `filesRead`, and a smoke step (used → delete the image block → not used → remove unused).
  - **Not done:**
    - Deleted files can't be brought back. Undo doesn't cover the `files` map.
    - Files can't be renamed.
    - Typst code that refers to a deleted file just shows the compile error.
    - Two tabs could race: one tab collects while another is storing a file. There is no cross-tab lock.
- [x] **6. Desktop finish.** Done 2026-11-30. Native dialogs and menus, `.typ` files linked to pages, the window title, the file association, and SQLite storage.
  - **SQLite (`store.rs`):** one `mycel.sqlite` at `app_data_dir()` keeps Yjs updates (`doc_updates`), assets, bookkeeping (`meta`) and page → file links (`links`). Migrations run from `PRAGMA user_version`; WAL + `synchronous=NORMAL`. A document is its update log; loading more than 64 updates compacts them into a snapshot through `store_doc_compact` (updates appended since stay after it). The webview calls `store_doc_*`, `store_asset_*` and `store_meta`, never SQL. The desktop and mobile handlers both expose these commands.
  - **Storage adapters:** `native-store.ts` implements `DocStorage`/`AssetStore` over the commands (bytes as raw IPC bodies), batching updates while one write is in flight; `storage.ts`'s `localStores()` picks SQLite in Tauri (desktop **and** mobile) and IndexedDB elsewhere, shared by `useWorkspace` and `usePageFiles`. On the first start the old IndexedDB workspace (index, each page, assets) is copied over once (`indexeddb-copied` meta key); the IndexedDB copy stays as it was.
  - **Linked files (`files.rs`):** "Open…" (native dialog), a `.typ` argument at launch, the file association and macOS `Opened` events all read the file; a second launch hands its arguments to the running app (`tauri-plugin-single-instance`). Opening follows the string literals the document refers to (`image("…")`, `include`, `bibliography`, …), **including referenced `.typ` files**, so `~/Downloads/x.typ` doesn't import all of Downloads; only regular files inside the folder count (≤500 files, ≤25 MB each). The UI finds the page already linked to the path or creates one, stores the referenced files with it, imports the source, then records the link (`link_opened`).
  - **Save:** "Save"/"Save As…" serialize the editor blocks through a new `EngineClient.serialize` (`typst` request/reply with an id), compare the on-disk file with the bytes Mycel last read or wrote (`SaveOutcome::Changed`) and ask before overwriting; writes go through a temporary file + rename. Files the page has but the folder lacks are written next to the linked file (`file_missing`/`file_write_new`, never replacing an existing file). "Save As…" confirms replacement in the native dialog, so its first save writes unconditionally.
  - **Menus (`menu.rs`):** File (New Page/Folder/Template, Open, Import, Save, Save As, exports, Close, Quit), Edit (undo/redo; macOS cut/copy/paste/select-all so the clipboard keys reach the webview), View, Page and Help. Each item emits its id as a `menu` event; `useDesktop` calls the same root action as the UI. Accelerators only on app-level actions: a menu accelerator takes the key before the editor sees it.
  - **Desktop UI (`useDesktop`, `App.vue`):** active only under `isTauriDesktop()`; `desktop.ts` is dynamically imported, so the browser build never loads the Tauri API. Adds "Save to file"/"Save as…" to the page menu, exports PDF/.typ through native save dialogs (browser downloads elsewhere), sets the window title (`Title •` while the page differs from its file) and asks before closing the window with unsaved linked changes. "Import Typst File…" copies a file into a new page instead of linking it.
  - **`tauri.conf.json`:** `.typ` file association (`text/x-typst`, role Editor). **Capabilities:** `core:window:allow-set-title`.
  - **Tests:** Rust `store.rs` (11), `files.rs` (8), `ipc.rs` (3); web `native-store.test.ts` (`decodeUpdates`); typecheck, production build, full smoke, `cargo test --workspace`, clippy.
  - **Not done:**
    - ~~Native self-test and a manual desktop pass~~: done 2026-12-01. The native self-test passes all 10 steps in WebKitGTK, and a manual pass of the menus, dialogs, Open/Save/Save As and the close guard found nothing broken. The file association (double-click in a file manager) and macOS/Windows remain untested.
    - A desktop run surfaced a sticky `TypeError: Load failed` in a live `@mycel/sdk` plugin: the native world cached a transient failed fetch until restart. `directFetcher` now retries idempotent fetches, and `set_main` drops failed resources (successes stay cached); see the DEVLOG entry.
    - File links are desktop-only; mobile has SQLite but no open/save-to-disk.
    - Quit from the menu bypasses the close guard (window close is guarded). The page content is in SQLite either way; only the file isn't written.
    - A linked page opened from the sidebar isn't compared with its file until a save, and external changes aren't watched.
    - Saving rewrites the file through the block model, so formatting the importer normalizes isn't preserved.

Editor and desktop polish (decided 2026-12-01: before Milestone 2's server), in this order:

- [x] **7. `#` menu and typed Typst calls.** Done 2026-12-01.
  - `#` in an empty paragraph opens the block menu (`/` stays as an alias). After `#` the query is an identifier, so `(`, `[` or a space closes the menu and leaves the text; Escape keeps it closed while typing on.
  - `TypstCode` (`packages/editor/src/typst-code.ts`): a plain paragraph holding a complete call (`#name(` / `#name[`, brackets and strings closed) is imported through the engine's `parse` when the caret leaves it (Enter, arrows, click). The importer decides the block: `#image("a.png")` → image, `#line()` → function block, mid-sentence calls → `rawInline`. `#hashtag` stays text.
  - The conversion is its own undo step (`stopCapturing` on the Yjs undo manager before and after). After an undo the same text is left alone; editing it makes it eligible again.
  - Tests: `test/typst-code.test.ts`, smoke step (`#head` → heading, typed `#line(length: 30%)` + Enter → block, undo, redo).
- [x] **8. Render code blocks in the editor (crop of the main compile).** Done 2026-12-01. Chosen over compiling each block separately because that loses document context (template show rules, counters, refs).
  - **Engine:** `Engine::regions(path, ranges, pad)` (`crates/typst-world/src/regions.rs`) walks the last successful compile's frames (groups with their transforms, text runs, shapes, images), resolves each item's span against the sources of that compile, and returns per range at most one `PageRect` per page: vertically the range's own items (+ `pad`), horizontally the page's whole drawn area, so template decorations around a block aren't cut off. Exposed as `regions` in WASM, `engine_regions` in Tauri (both handler lists), `EngineCore.regions`/`MycelEngine.regions`.
  - **Host:** after every successful pass, `engine-host.ts` asks for the regions of math blocks, raw Typst blocks and function calls without a body (a body is edited in place) and posts a `regions` message with that pass's page keys.
  - **UI:** `useEngineClient` turns rects into `RenderCrop`s over object URLs of the page SVGs (created on first use, revoked when no render uses the page), exposed as `blockRenders`; `App.vue` hands them to `setBlockRenders`.
  - **Editor:** `BlockRenders` (`packages/editor/src/block-render.ts`) puts each block's crops in a node decoration's spec; `SourceView` (block math, raw Typst) and `FunctionView` (body-less calls) read them via `blockRenderOf` and show `renderElement` (percent-based crop, so it scales with the column) instead of the source. Click/Enter still opens the source or call form; a block that draws nothing (`#import`, `#let`, `#set`) keeps showing its source.
  - **Tests:** Rust `tests/regions.rs` (6), engine `regions` test, smoke step (live plugin and display math render, click opens the source; screenshot `block-renders.png`).
  - **Not done:**
    - Scale follows the page: the text column maps to the editor column, so rendered text can look a little smaller than the editor's.
    - Something a block `place`s or floats elsewhere stretches its crop to cover it.
    - While the document has errors (or right after an edit), blocks show the last good render.
    - Inline math and inline Typst still show source (a crop is a full-width strip).
    - Renders blend into the editor's theme (light: `multiply`; dark: `invert` + `hue-rotate(180deg)` + `screen`). Photos or filled shapes inside a rendered block look inverted in dark mode; the preview keeps the real colours.
    - The native self-test doesn't check `engine_regions` yet; the smoke test covers WASM.
- [x] **8b. Custom templates and fonts.** Done 2026-12-01 (asked for, to write a thesis with the Laurea template, `~/dev/git/work/laurea-templates`: a package with `typst.toml` and `[template]`, fonts Aptos/Trebuchet MS).
  - **My templates:** "New from template" has a "My templates" section above Typst Universe with "Upload folder…" and "Upload .zip…". `planPackage` (`apps/web/src/utils/packages.ts`) roots the package at the shallowest `typst.toml` (`.git`, `.github`, hidden and >25 MB files left out), `readManifest` reads `[package]` and `[template]`, and `tarGz` packs the files (ustar + fflate, fixed mtime, so the same files give the same archive). The archive and thumbnail are assets; the entry (`LibraryPackage`) is in the workspace index's `library` map under `@local/name:version`, which plain `typst` also understands once the package is installed locally. A package without `[template]` is listed but can only be imported.
  - **Starter versions:** `pinLocalImports` points a starter's `@local/name:<other version>` import at the uploaded version (the Laurea repo's starter imports 0.2.0 while `typst.toml` says 0.2.1).
  - **Fonts:** "Fonts…" in the page menu (`FontsDialog.vue`) adds `.ttf`/`.otf`/`.ttc` files to the index's `fonts` map and lists the families the open page asks for but no font provides (from Typst's "unknown font family" warnings).
  - **Engine:** `useLibrary` sends a `library` message (packages and fonts the engine hasn't had) when the workspace opens, before the first page, and whenever the library changes. The host chains it like `files`; renders, starters and function lookups wait for it. `directFetcher` refuses `@local` specs with a message pointing at My templates.
  - **Local template files:** a header importing a `.typ` next to the document (`#import "template.typ": thesis` + `#show: thesis.with(..)`) is now a template header (`detect_template`), and `Engine::package_functions` lists a project file's functions, so the options form and `#` menu work for templates that aren't packages.
  - **Tests:** store library tests (+5), `test/packages.test.ts` (manifest, plan, tar round trip, version pinning, and the real Laurea repo when it's checked out), Rust `importer_should_read_a_local_template_file_header` and two inspect tests, smoke steps (zip upload with a stale starter version, new page, options form, reload; add a font). The Laurea package itself compiles its thesis starter (14 pages, no diagnostics) through the real WASM engine.
  - **Not done:**
    - Removing a font takes effect after a reload (the engine can't unload fonts).
    - An exported page that imports `@local/…` needs the package installed for plain `typst`; the export doesn't bundle it yet.
    - No "Fonts…" item in the desktop menu bar yet; the native self-test wasn't run (no new Tauri commands).
    - Done (2026-12-02): desktop engines also use the installed system fonts (see "System fonts on desktop").
- [x] **8c. Template starters with comments, comment and import blocks.** Done 2026-12-01 (asked for after trying the Laurea template).
  - The importer only recognized a template header at the very top, and the Laurea starter begins with two `//` lines, so the header became raw blocks and the options form fell back to Mycel's default template. `detect_template` now skips leading comments; they stay as the document's first blocks (the header is always written first; comments don't render).
  - Raw Typst blocks that draw nothing display readably (`rawDisplay`, `packages/editor/src/raw-kind.ts`, via the source view's `describe` option): comment-only blocks as a tinted note without the `//` markers and decorative `═══` rule lines; import-only blocks as a quiet "Uses request, when-ready from @mycel/sdk 0.1.0" line. Clicking still opens the source.
  - Pages created before this keep their raw header blocks; start a new page from the template to get the recognized header.
- [x] **8d. Front matter in the editor.** Done 2026-12-01. `FrontMatter.vue` in `EditorPane`'s `before` slot (only when the page has a template); content arguments use `ContentField.vue` (a small Tiptap editor; markup goes through the engine's `parse`/`serialize`, saved 400 ms after typing stops); strings are text fields, other values code fields; "All template options…" opens the dialog. `documentOutline` (`@mycel/editor`) and `useDocumentOutline` keep the Contents list (depth 3) in step; since 2026-12-02 that list is the editor's `ContentsPanel.vue` (sticky column beside the document for any page with 2+ headings, shown from a 56rem-wide pane, hide button remembered in `mycel:contents`, scroll-spy in `useHeadingSpy`), no longer part of the front matter; entries jump with `preview.reveal`. The document's editor has the extra class `doc-editor` (tests target it; the fields reuse `.editor` styles). Decision notes: The template's arguments the document sets (title, author, abstract, …) as fields at the top of the editor: content arguments (`[...]`) as small rich-text editors, strings as text fields, other values as code. Below them a Contents block built live from the editor's headings (click to jump). Chosen over showing the template's rendered front pages, which would be exact but read-only and push the body down.
- [x] **8e. References.** Done 2026-12-01. `References` (`packages/editor/src/references.ts`) decorates every `@key` raw inline node with what it resolves to; the inline source view shows it as a chip (`data-kind="ref-citation|heading|figure|table|equation|label|unknown"`), the full entry on hover, Ctrl/⌘-click on a label reference jumps to the block. Citations come from the page's `.bib` files (`parseBibtex`, author–year text; `App.vue` reloads them when the page's files change and calls `setCitations`); labels from `documentLabels` (block `label` attributes, raw blocks ending in `<label>`, and `#figure(..) <label>`). The importer now keeps a call labelled on its own line (`#figure(..) <tab>`) as a block with a `label` attribute, so labelled figures and tables render in the editor too. `ReferenceMenu` (`reference-menu.ts`): `@` at the start of a word searches sources and labels and inserts `@key`; it reports `SlashMenuState`, so the block menu's popup shows it ("Insert reference"). Not done: Hayagriva `.yml` bibliographies for the `@` menu. **Adding sources** (2026-12-05): the `@` menu's "Add a source…" opens a form or takes pasted BibTeX or a DOI, writes the entry to the bibliography's `.bib` (creating `refs.bib` and a `#bibliography` block when needed) and cites it; see DEVLOG.
  - **As Typst prints it (follow-up, same day):** `Engine::texts(path, ranges)` (`regions.rs`) returns the text each source range produced in the last successful compile and the style of its longest run (`RangeText`/`TextStyle`: family, size, weight, italic, colour). It anchors at the element's own position (introspector query for headings, refs and cites) so table-of-contents copies and running headers don't count; for a heading it also takes the runs right before it on its line (numbers a template prints with `counter(heading).display()`); a reference with no runs of its own (`Table 1`, from the figure's supplement and counter) takes the text inside the link Typst made for it; soft hyphens from line breaks are joined back. The host asks for every heading, every `@reference` (found in order in its block's source, inline nodes have no spans) and the first paragraph, after each successful pass, in the `regions` message.
  - Chips show Typst's text (`(Westerman, Bonnet & McAfee 2014)` from the Laurea Harvard CSL, `Table 1`), falling back to the author–year guess before the first compile. The second key of a merged citation (`@a @b`, printed as one group) keeps the guess.
  - `HeadingLookExtension` (`heading-look.ts`): each heading gets the template's font, size relative to body text, weight and style (colour only when it is a real colour, so near-black headings stay readable in the dark theme), and its number as a widget; the Contents list shows the numbers. With a template, the editor's body font follows the body text Typst set (`bodyStyle`). Uploaded fonts are registered with the page under the family name read from the file (`utils/fontName.ts`), so a template's own font shows in the editor too.
  - Originally planned as: Citations (`@key` with a `.bib` in the page's files) as chips reading "Author et al., Year" with the title on hover, and an `@` search over the bibliography to insert one (simple author–year text, not the CSL style). Label references (`@tab-barriers`) as chips naming the target, clicking jumps to it.
- [x] **8f. Backlinks.** Done 2026-12-01. Within a document: on labelled blocks and bibliography entries, where they're referenced, with jumps. Between pages: page links and a "linked from" list (pulls Milestone 4's backlinks forward).
  - **Page links** are link marks with `href` `mycel://page/<id>` (`packages/editor/src/page-links.ts`; `@mycel/store` has the same prefix as `PAGE_LINK_PREFIX`). No model or serializer change: they export as `#link("mycel://page/<id>")[Title]`, which plain `typst` compiles (Typst only checks a URL's length). Tiptap's Link strips hrefs with unknown schemes, so `schema.ts` registers `protocols: ["mycel"]`.
  - **`PageLinks` extension:** `[[` opens a page search (title and folder path; titles starting with the query first) in the shared popup ("Link to page"); Enter inserts the page's title as a link. "New page “…”" creates a sibling page without opening it. Ctrl/⌘-click opens a page link; links to deleted pages get a `page-link-missing` span (struck through), and each link's tooltip is the page's current title. `refreshPageLinks` redraws after the page list changes. Style page links by `a[href^="mycel://page/"]`: inline decorations land on a span *inside* the `<a>`.
  - **Opening a page link** also works from the link bubble (it reads "Page: Title") and from a click on the link in the preview (`usePreviewJump`'s `openPage`).
  - **Store index:** `pageLinks` (page → linked page ids) in the index doc, recorded by `openPage` from the Yjs fragment (`pageLinksIn`) 400 ms after edits stop and on close; `linksFrom`/`linkedFrom`; `indexLinks()` loads pages without an entry once (the web app runs it 1.5 s after the workspace opens); `remove` drops entries; `observe` also fires on link changes.
  - **Linked from:** `PageBacklinks.vue` in `EditorPane`'s new `after` slot (hidden when nothing links to the page), from `useWorkspace().linkedFrom`.
  - **In the document:** `References` also collects `referenceUses` (each `@key`'s textblock path, nearest heading and text before it) and adds widgets: "Referenced N times" on each referenced labelled block (inside a heading, after other blocks), and "N of M sources cited" after a `#bibliography(..)` block (function or raw block) listing each source with buttons per citing section and uncited sources last. Buttons call `onJump` → `preview.reveal`.
  - `triggerMenuPlugin` (`trigger-menu.ts`) is the shared machinery of the `@` and `[[` menus.
  - **Fixed on the way:** switching pages kept the previous page's block renders, heading looks and printed references until the new compile, so a crop of the old page could show on the new page's blocks; `switchTo` now clears them.
  - **Tests:** store +5 (`page links`), editor `test/page-links.test.ts` (8), smoke step (heading and bibliography backlinks + jump highlight, `[[` link, Ctrl-click, "Linked from", back).
  - **Not done:**
    - Link text is the title when inserted; renaming the page doesn't change it (the tooltip and bubble show the current title).
    - Within-document backlinks only count `@key` in inline references, not inside raw Typst blocks; a bibliography in a `.yml` (Hayagriva) isn't read.
    - No graph view and no backlinks for `@page` mentions (Milestone 4); exported `.typ` keeps `mycel://` links, which don't resolve outside Mycel.
- [x] **8g. Editor zoom.** Done 2026-12-01 (asked for). Zoom bar on the editor pane like the preview's; Ctrl/⌘ +/−/0 and Ctrl + wheel; CSS `zoom` on the document column (`useEditorZoom`, shared bits in `useZoom.ts`, `ui/ZoomBar.vue`). Untested in WebKitGTK: check that clicks still place the caret right when zoomed.
- [x] **9. Two pages side by side.** Done 2026-12-01. Split view with an editor per pane (like VS Code split editors), each with its own preview mode.
  - **Shape:** `App.vue` is now the shell (workspace, sidebar, library, dialogs, header, desktop menu, workspace-wide page actions) and renders one or two `components/pane/PageView.vue`. A pane owns its editor, preview, view mode, compile state, page files and engine. `components/pane/context.ts` is the contract the shell uses to reach the focused pane (`PaneHandle`), provided by `App.vue` and registered by each pane.
  - **Documents:** `useOpenPages` ref-counts open pages by id; two panes showing one page get the same `Y.Doc`, so edits sync live through the Collaboration extension. Closing a pane decrements, the last close destroys.
  - **Engine per pane:** each pane connects its own engine (`connect.ts`), and the second one exists only while two panes are open. On desktop `EngineState` became `Mutex<HashMap<u32, Arc<Mutex<Engine>>>>`; every `engine_*` command takes `engine: u32`, and `engine_close` frees it. `native-host.ts` is `startNativeHost(engine, onMessage)`/`closeNativeEngine(engine)`, and `connect.ts` closes its native engine on disconnect. In the browser the second pane is a second Web Worker.
  - **Opening one:** Ctrl/⌘+\ splits the focused page (when already split it focuses the other pane, not a third), the header's split button, "Open to the side" in a sidebar row's menu, Ctrl/⌘-click on a page row, and View → "Two Pages Side by Side" / Page → "Open to the Side" in the desktop menu.
  - **Focus:** clicking a pane focuses it; header, sidebar highlight, page actions, dialogs, menus and `useDesktop` (save/save-as/link/title/close guard) follow the focused pane. Links open in the pane they were clicked in.
  - **Narrow screens:** only the focused pane's body is shown; the divider is hidden; clicking the other pane's title focuses it.
  - **Layout:** `useSplitLayout` remembers open pages, their view modes, the focused side and the divider ratio in `localStorage` (`mycel:layout`) and restores them on load. The divider is a keyboard separator: arrows ±2%, Shift ±10%, Home/End to the limits, double-click resets; dragging uses pointer capture.
  - **Shortcuts moved:** the sidebar toggle is now Ctrl/⌘+Alt+B (Bold stays Mod-b) and Ctrl/⌘+\ is the split; `ShortcutsDialog` and the header's `aria-keyshortcuts` say so.
  - **Also split out:** `useTemplateCatalog` (the catalog, from `useTemplateState`), `useWorkspaceActions` (add/move/rename/delete across panes), `useEditorSession`/`SlashMenu.vue` take a `listboxId` so two editors don't share DOM ids.
  - **Gotchas:** code that read the one global engine's `status`/`pages`/`source` now reads the focused pane's; `App.vue`'s focused page must be read from `workspace.pageList` (not `workspace.get`) so title edits show. The smoke test targets `.page-view[data-pane]` and `.doc-editor`, and its first-run page is the welcome page while later steps leave `basic-resume` open.
  - **Checked:** web typecheck and build, `bun run test` (editor 121, engine 33, store 35, web 25), full `bun run smoke` including new split steps (Ctrl+\ split and refocus, edits in both panes on one doc, divider keys, close, open-to-side, reload restore, narrow focus, Ctrl+Alt+B), clippy `--workspace --all-targets`. Not checked: WebKitGTK (desktop) by hand, and the native self-test with two engines.
- [x] **10. Desktop: file handling.** Done 2026-12-02 (code checked by clippy, tests and the typecheck; not yet tried in the running app).
  - **Close/quit guard:** `useDesktop`'s close handler now checks every open pane (`DesktopOptions.panes()`), deduplicated by page, and names all unsaved pages in one native dialog. macOS ⌘Q (system Quit) is still not routed through it.
  - **Linked files stay in sync:** `files.rs` `check_link`/`keep_linked`/`reload_linked` (commands `link_check` → `"same"|"changed"|"missing"|null`, `link_keep`, `link_reload`) compare the file with `Link.disk`. `watch.rs` (`LinkWatch`, `notify-debouncer-mini` 0.8 / `notify` 9, 400 ms) watches the parent folders of the files linked to the pages shown in the panes (`link_watch(pageIds)` replaces the set) and emits `linked-file-changed {pageId, state}` only when the bytes differ from `Link.disk`; `LINK_WRITES` serializes it with `save_linked`, so Mycel's own saves never trigger it. `useDesktop.reviewLinked` runs when a page appears in a pane, when its file is reopened and on the event; one in-flight review per page. Load imports the disk version into the pane showing the page; **Cancel = Keep**: `link_keep` records the disk bytes as `disk` and their text as `saved`, so the same change isn't asked again, the page shows as unsaved, and the next save overwrites without the "changed on disk" question. A deleted file is announced once, not asked about.
  - **Open Recent:** `recent.rs` keeps up to 10 paths (most recent first, canonical, deduplicated) as JSON in the SQLite `meta` table (`recentFiles`), recorded on Open…, files handed over from outside and Save As (not Import). File → Open Recent (after Open…) is rebuilt on the main thread on every change; ids `open-recent:<n>`, `clear-recent` are handled in Rust (`menu::forward` asks `recent::handle_menu_item` first) and open through `open_from_outside`. A missing file is dropped from the list. Rust tells the UI through a new `notify` event (status line).
  - **Untested:** the GTK submenu redraw, the native Load/Keep dialog, Load into the second pane, macOS FSEvents paths.
- [x] **11. Desktop: CSP.** Done 2026-12-02. `tauri.conf.json` `app.security.csp`: `default-src 'self'`; scripts `'self' 'wasm-unsafe-eval'` (no inline, no eval: a document's `#link("javascript:…")` in the `v-html` SVG preview can't run); styles `'self' 'unsafe-inline'` (Vue/Tiptap `style` bindings) with `dangerousDisableAssetCspModification: ["style-src"]`, because Tauri's injected nonce would otherwise switch `'unsafe-inline'` off; images `'self' blob: data: https://packages.typst.org`; fonts `'self' blob: data:`; `connect-src 'self' ipc: http://ipc.localhost https:` (any https because `@mycel/sdk` `request()` fetches whatever URL a document names; plain `http:` stays blocked); workers `'self' blob:`; `object-src`/`frame-src`/`form-action`/`base-uri` none. Applies to Android/iOS too (same config).
  - **Tauri applies the CSP only to built assets**, never to a `devUrl` (desktop dev loads the dev server directly), so `cargo tauri dev` and the old self-test never saw it. Two checks do: `bun e2e/csp.ts` (after `bun run build`) serves `dist/` with the policy read from `tauri.conf.json` and drives the app in Chromium (first compile, IEEE sample, gallery thumbnails), failing on any violation (`CSP_SET="img-src='self'"` overrides one directive to try a change); and the self-test now fails on violations and reports `cspActive` (an `eval` probe). Run it in a production build: `cargo tauri build --no-bundle --config '{"build":{"beforeBuildCommand":""},"app":{"windows":[{"title":"Mycel","width":1280,"height":800,"dragDropEnabled":false,"url":"index.html?selftest"}]}}'`, then `WEBKIT_DISABLE_DMABUF_RENDERER=1 GDK_BACKEND=x11 target/release/mycel-app`; the report replaces the page (the dev-server POST is skipped). Passed 2026-12-02 in WebKitGTK: `cspActive: true`, all steps ok, no violations. That binary opens the self-test, so rebuild before using it as the app.
  - Not checked under the CSP: the full desktop UI in WebKitGTK (Chromium covers it), Android.
- [ ] **12. Desktop: window and feel.** Remember window size/position, audit menu vs editor shortcuts, WebKitGTK keyboard (no `focusgroup`) and drag-and-drop checks, the 2.4 s keystroke stall.
  - [x] **Window state** (2026-12-02): `tauri-plugin-window-state` 2.5 with SIZE | POSITION | MAXIMIZED | FULLSCREEN (not VISIBLE: a window closed hidden would never show). Saved to `~/.config/dev.getmycel.mycel/.window-state.json` (`eu.snoozyman.mycel` before the identifier change); checked on KDE Wayland/XWayland: resized to 1000×700, closed, reopened at 1000×700 and the same place.
  - [x] **Shortcut audit** (2026-12-02): Ctrl+Shift+S was both Save As (menu accelerator, wins on desktop) and Tiptap's strikethrough; strikethrough is now **Mod-Shift-x** (`MycelStrike` in `schema.ts`, StarterKit's `strike: false`, test in `editing.test.ts`; bubble tooltip and list updated). Ctrl+/ matches the character (works as Ctrl+Shift+7 on Nordic layouts); Ctrl+\ also matches the `\` character, not only the US key. `ShortcutsDialog` now lists block shortcuts (headings Mod-Alt-1..6, lists Mod-Shift-7/8/9, quote, code block, Tab, Shift+Enter), `@`/`[[`, Mod-Y and, on desktop, a Files group (N/O/S/Shift+S/W/Q). Vite treats `<search>` as an element (the gallery's Vue warning). Not done: menu accelerators for View items (Ctrl+Alt+B, Ctrl+\, Ctrl+Alt+P, Ctrl+/) — check first that the menu and the window listener don't both fire; Alt+F10 may clash with window managers; whether Ctrl +/−/0 zooms the whole WebView2 page outside a pane (Windows).
  - [x] **WebKitGTK keyboard checks** (2026-12-02, real input through `ydotool` on KDE Wayland, release app, Nordic layout): Ctrl+N goes through the menu (new page); Ctrl+Shift+X strikes the selection; Ctrl+Shift+S opens the native Save dialog and doesn't touch the text (menu wins); Ctrl+/ typed as Ctrl+Shift+7 opens the shortcut list; Ctrl+\ on the physical key splits; Alt+F10 enters the format bubble and arrows move between its buttons (roving tabindex works without `focusgroup`; KDE doesn't take Alt+F10). Found: on the Nordic layout Ctrl+Shift+7/8/9 never reach Tiptap's list shortcuts (the key is `/`, `(`, `)`), so those three list shortcuts don't work there; F10 doesn't open the GTK menu bar while the webview has focus.
  - [x] **2.4 s stall — gone (2026-12-02).** Two `?bench=5000` runs in the release desktop app (native engine, WebKitGTK): keystroke max 27 / 183 ms (was ≈ 4.93 s every run), `keystrokeSync` max 3 / 5 ms (was ≈ 4.88 s), p50 16 / 13 ms, p95 19 ms. The 183 ms is outside the synchronous handling (render landing or GC). Most likely fixed by the compile performance review (`SpanIndex` for `regions`/`texts`, `useNearViewport`).
  - [x] **Cold compile on desktop**: the host reports 1,829 / 1,698 ms in the same runs (576 ms when native compile landed); warm 3 ms. Not the system fonts: `profile` with `--features system-fonts` scans 1,103 faces in 150 ms (on its own thread in the app) and compiles cold in 533 ms vs 520 without. The full cold round trip grew less (1,317 → 1,991 ms) than the host's `millis`, so part of the time moved inside the timed span; the rest is host work added since (packages, SVG of 310 pages over IPC). A one-time cost on opening a 5,000-block page; left as is.
  - [x] **Menu bar can be hidden** (2026-12-07): View › Hide Menu Bar / Ctrl+M, Alt peeks, remembered; see the DEVLOG. Not yet tried by hand.
  - [ ] **Drag and drop**: not checked. Pointer input through `ydotool` works only with a flat acceleration profile on its virtual device (KWin D-Bus `org.kde.KWin.InputDevice.pointerAccelerationProfileFlat` on `/org/kde/KWin/InputDevice/eventN`) and the window raised first; KWin coordinates are logical (screenshot px ÷ 1.25 on a 1.25 output), and `import` screenshots lag one action. Too unreliable on a live desktop; do it by hand or in a nested session.
  - Earlier notes on driving the app: On KDE Plasma Wayland, `xdotool` can't focus or type into the XWayland window (synthetic X input is ignored); a KWin script over D-Bus can activate or close it (`workspace.activeWindow = w` / `w.closeWindow()` via `qdbus6 org.kde.KWin /Scripting loadScript`), but keys still don't arrive. Options: `ydotool` (uinput, needs root to set up) or `WebKitWebDriver` + `tauri-driver` (not installed). The WebKitGTK menu-accelerator behaviour (does Ctrl+Shift+S reach the webview too?) is also unchecked.
- [ ] **13. Desktop: shipping.** Real app icon, release bundles (AppImage/deb/rpm, dmg, msi/NSIS), updater.
  - [x] **Linux bundles** (2026-12-02): `cargo tauri build` (from the repo root) makes AppImage (135 MB), deb and rpm (37 MB). Tauri's default desktop entry had `Exec=mycel-app` without `%F` (the file manager wouldn't pass the file), empty `Categories` and the crate description as comment, and nothing defined `application/vnd.mycel+zip`. Now: `bundle.linux.{deb,rpm}.desktopTemplate` = `src-tauri/linux/mycel.desktop` (`Exec={{exec}} %F`), `files` installs `src-tauri/linux/mycel-mime.xml` to `/usr/share/mime/packages/mycel.xml` (shared-mime-info's dpkg/rpm triggers rebuild the database), `category: Productivity` (→ `Office;`), short/long descriptions. `.typ` uses shared-mime-info's own `text/vnd.typst` (was `text/x-typst`, which nothing defines). Checked by unpacking the deb and listing the rpm; not installed on a Debian/Fedora machine. The AppImage registers nothing by itself (needs AppImageLauncher or the hand-made entry).
  - [ ] **macOS and Windows bundles**: `.github/workflows/desktop-release.yml` builds Linux (ubuntu-22.04), macOS arm64 + x64 (dmg) and Windows (msi + NSIS) on a manual run (artifacts) or a `v*` tag (draft release). Not run yet: needs a push; the macOS/Windows code paths (`menu.rs`, `file_reveal`) have never been compiled. Unsigned: Gatekeeper and SmartScreen will warn (signing needs an Apple Developer ID and a Windows code-signing certificate).
  - [x] **App icon** (2026-12-02): a page with a folded corner and mycelium growing across it from the bottom-left corner (trunk and three branches, one thread off the page), on the accent green. Source `apps/desktop-mobile/src-tauri/icons/source/mycel.svg`; `icons/source/build.sh` regenerates everything: Tauri's set (`cargo tauri icon`), iOS from a full-bleed copy (iOS fills transparent corners with white), and the Android adaptive foreground (artwork only, scaled 0.74 into the safe zone) on `#2a6656`. The web favicon is the same SVG (`apps/web/public/favicon.svg`). Checked at 512/32/16 px and under the Android circle mask; not seen on a device.
  - [x] **Window icon and identifier** (2026-12-02): KDE Wayland showed its generic "W": the window's app id was the binary name (`mycel-app`), and KWin looks for a desktop entry of that name. `run()` now calls `glib::set_prgname("Mycel")` before GTK starts, so the app id and X11 WM_CLASS match the bundles' `Mycel.desktop` (template `StartupWMClass=Mycel`); a hand-made entry must be called `Mycel.desktop` too. The identifier is now `dev.getmycel.mycel` (was `eu.snoozyman.mycel`): Android `namespace`/`applicationId` and Kotlin package dirs moved (the gitignored `generated/` sources are regenerated on build; on a phone it installs as a new app), and on Linux `migrate::old_identifier_folders` renames the old data/config/cache folders once at startup (tests in `migrate.rs`). Checked by hand: the icon on KDE Wayland and the move of real data.
  - [ ] **Updater** (2026-12-04, app side done; releases not yet). `tauri-plugin-updater` 2.14 (desktop only), `src-tauri/src/update.rs` (`update_check` / `update_download` / `update_install`), Help › Check for Updates… (`check-updates`), `useAppUpdate.ts` + `UpdateNotice.vue` (quiet check 10 s after start; Update and restart → download → unsaved-changes question → install + restart). `requireSignedVersion: true` (CLI 2.12 binds the version into the signature, `tauri-cli` `bundle.rs:312`). Signing key: `~/.tauri/mycel.key` (password in `mycel.key.password`, public key in `tauri.conf.json`), on the developer's machine only. Back it up: a lost key means no update can ever be installed by existing apps. **Left to do:** (1) ~~repo secrets~~ `TAURI_SIGNING_PRIVATE_KEY` / `_PASSWORD` set on getmycel/mycel 2026-12-04 (the key file's contents, the password without its newline); (2) ~~release workflow~~ done 2026-12-04, not run yet: `desktop-release.yml` builds with `--config '{"bundle":{"createUpdaterArtifacts":true}}'` when the secret is there (with a pubkey and no private key `tauri build` fails, so it's not in the shared config; a tag fails without it), collects `.sig` and the macOS `.app.tar.gz` (renamed `Mycel_<v>_darwin-<arch>.app.tar.gz`, both Macs make the same name), and a `manifest` job writes `latest.json` with `scripts/updater-manifest.ts` (one `{os}-{arch}-{installer}` key per bundle; fails on a tag that isn't the `tauri.conf.json` version or a bundle without `.sig`); (3) hosting: GitHub Releases (user's choice). Endpoint `https://github.com/getmycel/mycel/releases/latest/download/latest.json`, which skips drafts, so a version is offered once its release is published. Needs the repo public; until then the quiet check fails silently. deb/rpm installs update through `pkexec dpkg -i` / `rpm -U` (asks for a password). Not tested end to end: needs two signed bundles and a served manifest.
- [x] **README** (2026-12-02): `README.md` with screenshots in `docs/images/`, taken by `apps/web/e2e/readme-shots.ts` (fresh profile, 1440×900 at 2×, phone 390×844; `bun run dev`, then `bun e2e/readme-shots.ts` in `apps/web`). The smoke test's `screenshots/` is no longer tracked (gitignored; smoke still writes there). Licenses (2026-12-02): the app is AGPL-3.0-or-later (`LICENSE`); the libraries (`doc-model`, `typst-world`, `engine-wasm`, `packages/*`), `@mycel/sdk`, the built-in plugins and the two `.typ` files compiled with documents (`default-template.typ`, `preview-checkboxes.typ`, SPDX header) are MIT OR Apache-2.0 (`LICENSE-MIT`, `LICENSE-APACHE`). A new crate or package picks one of the two explicitly; contributions from others need a CLA if relicensing should stay possible.
- [ ] **Website** (2026-12-02; app.getmycel.dev deploys from CI since 2026-12-07, job `deploy-app` in `ci.yml`, as Cloudflare's Git builds have no Rust): `apps/site` (getmycel.dev: one static landing page, images from `docs/images` as WebP, link-card tags with `images/og.png`) and `apps/web-host` (app.getmycel.dev: `bun run build` builds `apps/web` and copies `_headers` into `apps/web/dist`). Both are Cloudflare Workers with static assets and a custom domain only (`workers_dev`/`preview_urls` false), deployed with `bun run deploy` (Wrangler, `wrangler.jsonc`). `_headers`: CSP (the app's matches the desktop CSP minus `ipc:`), HSTS, nosniff, referrer and permissions policy. The WASM engine is 24.8 MiB (25,998,892 bytes, ~210 KB under the limit), close to the 25 MiB per-file limit of Workers assets: `wasm-opt` or a split would be needed if it grows. app.getmycel.dev is deployed (2026-12-05, version `bc8b752e`); getmycel.dev not checked. The repo is public since 2026-12-04, so GitHub and download links (Releases) can go on the site now; none are there yet.

- [x] **Menus by scope** (2026-12-02, asked for: the ⋯ menu was crowded). `apps/web/src/commands.ts` lists every command once (id = the desktop menu's id, label, scope `page`/`workspace`/`app`, optional shortcut hint); `menuItems(groups)` builds `ActionMenu` items with separators. Page ⋯ (`PAGE_MENU`): Template options…, Files… | Export PDF, Export .typ | Delete page…. "Mycel ▾" (`WORKSPACE_MENU`, the brand in `AppHeader`): Library… | Keyboard shortcuts, About. Star: a toggle after the title (`.star-toggle`, `aria-pressed`). All of them run `onMenuCommand(id)` in `App.vue`, the same handler as the desktop menu bar (File › Library… added in `menu.rs`). Save/Save as are only in the desktop File menu. `MissingFontsNotice` (in the `.app-notices` row with `BlockedHostPrompt`) offers Add font… when the page names unavailable fonts. Rule: a new command goes in `commands.ts` and `onMenuCommand`, and in `menu.rs` with the same id if the desktop menu should have it.
- [x] **Library dialog** (2026-12-02): `LibraryDialog.vue` with tabs Templates · Fonts · Plugins (`dialogs/library/*Panel.vue`, ARIA tabs with roving tabindex and arrow keys); replaces `FontsDialog`/`PluginsDialog`. My templates upload/remove moved there; the gallery only chooses (and has "Manage in Library…"). `AppDialogs.openLibrary(tab?)`, with `openFonts`/`openPlugins` as wrappers.
- [x] **Contents panel** (2026-12-02): see 8d.
- [x] **Which template a page uses** (2026-12-02): `FrontMatter.vue` opens with a line naming it (function name as a label, package and version, "My templates" for `@local`; full spec on hover) and the Options… button, moved out of the `<summary>`. Only on pages with a template, as before.
- [x] **Templates with several starters** (2026-12-02): Typst's `[template]` names one starter; a package like laurea-templates has two (`main.typ` thesis, `long-report.typ`). `TemplateStarter.starters` lists them: `[tool.mycel] templates = [{ name, entrypoint, thumbnail? }]` when given, else top-level `.typ` files of the template folder that import the package and `#show:` one of its functions (named after it, the `[template]` one first); empty for one starter. `Engine::template_starter_for(spec, entrypoint)` opens a chosen one and leaves the other starters' files out. "New from template" on such a package asks in `StarterDialog.vue` (worker message `templateStarters`), then names the page after the starter. Checked with the real laurea package (Thesis / Long report, Long report compiles). laurea-templates itself got `[tool.mycel] templates`, matching versions, explicit exports and MIT / MIT-0 (its own repo).
- [x] **One Export… in the page menu** (2026-12-02): the four export items are one "Export…" (`export` command) opening `ExportDialog.vue`: PDF, Mycel document (.mycel), Web page (.html), Typst source (.typ / .zip), each with a one-line explanation; the last choice is remembered (`mycel:export-format`) and Export runs the old command (`export-pdf`, …). The desktop File menu has the same single Export… (`menu.rs`). Smoke drives exports through the dialog (`exportAs`).
- [x] **Open files vs workspace pages** (2026-12-02): a page that is the working copy of a file on disk has `PageMeta.file` (its path; `Workspace.setFile`, `openFiles()`); such pages are out of the tree, Recent and Starred, and listed in the sidebar's "Open files" (`OpenFiles.vue`: file icon, file name, path tooltip, ● when unsaved; menu Show in folder / Move into workspace / Close file, no Delete). The page menu of a file is `FILE_MENU` (Close file instead of Delete page). Close asks Save / Don't save / Cancel (`ConfirmDialog` `alternativeLabel`, `AppDialogs.choose`) when the working copy differs from the file, then removes only the page record. Save As on a workspace page confirms it becomes a file (Export .mycel keeps a copy instead). Move into workspace removes the link (`link_remove`) and clears `file`. Show in folder: `file_reveal` (xdg-open / open -R / explorer /select). Header: a file badge (name — folder, ● unsaved). Pages linked before this become open files the next time their file is opened. Checked by hand 2026-12-02: the Open files sidebar in the desktop app.
- [x] **.mycel files, part 2: desktop** (2026-12-02): Save As offers `.mycel` first (`<title>.mycel`, `.typ` still a choice in the dialog) and a page linked to a `.mycel` saves a fresh bundle there (`file_save` with `format: mycel`: body = source length (u32 LE) + source + zip; the link keeps the zip bytes as `disk` for outside-change checks and the source as `saved` for unsaved-changes checks; no "write missing files next to it"). Opening a `.mycel` (Open dialog, file manager / command line, macOS `Opened`) hands its bytes to the UI (`Opened.bundle`, `file_opened_bytes`), which unpacks it (`unpackBundle`: manifest `main`/`title`, else `main.typ` and the file name) into a page linked to the file; "load from disk" after an outside change and "Import a copy" do the same. File association `.mycel` (`application/vnd.mycel+zip`). Checked by hand 2026-12-02: opening and saving `.mycel` through the desktop dialogs. Also checked: opening from the file manager (Dolphin) with the association set up by hand in `~/.local/share` (release binary, `.desktop` entry, mime XML); the bundles' own registration is untested.
- [x] **.mycel files, part 1** (2026-12-02): "Export .mycel" (page menu and desktop File menu) writes `<title>.mycel`, a zip like a `.docx`: `main.typ`, the page's files, every package the last compile used under `packages/<ns>/<name>/<version>/` (`typst --package-path` layout; `@mycel/sdk` excluded, built-in plugins included) and `mycel.json` (`format`, `version: 1`, `main`, `title`, `packages`). Import accepts `.mycel` (zip path; the manifest isn't a page file), so the bundled packages become page files and the world reads them before anything else (`bundled_package_file`), offline and exact. Checked: the IEEE sample's bundle (charged-ieee 0.1.4 with its LICENSE, github-card) imports and compiles; unzipped, `typst compile --package-path packages` works offline except for `@mycel/sdk` users. Part 2 (decided: Save on desktop defaults to `.mycel`): desktop Save/Save As writing `.mycel` with a link and change detection, opening `.mycel` from the file manager and the Open dialog, the file association.
- [x] **Inline calls and style marks** (2026-12-02): typed `#text(purple)[hello]` used to stay escaped text. Now `#text(<color>)`/`#text(fill: <color>)` (colour expressions only), `#highlight[..]`/`(fill: ..)`, `#smallcaps`, `#sub`, `#super` are marks in `mycel-doc-model` (`mark::COLOR` … with `Mark::with_attr`; import `inline_call` + `is_color`, serialize `wrap_call`) and in the editor (`style-marks.ts`: CSS for Typst's named colours, `rgb`, `luma`; highlight default `#fffd11a1`). `InlineCalls` input rules: a closing `]` turns a typed call into its mark (`#strong`/`#emph`/`#underline`/`#strike` too) or a `rawInline`; a space after `#f(..)` or `#a.b` makes a `rawInline`; `\#` stays text, `#tag ` stays text, and a call that is its whole paragraph is left to the existing "becomes a block when the caret leaves" logic (input rules also run on Enter). Format bubble: Highlight toggle and a text-colour row (Typst's 18 named colours + None). Fixed on the way: the editor was `white-space: normal` (Tiptap doesn't inject ProseMirror's CSS here), so a space typed at the end of a run became a no-break space (`~` in Typst) and spaces next to inline nodes were dropped; `.tiptap` now has ProseMirror's `pre-wrap`/`break-spaces`. Regenerated fixtures also picked up labelled figures as `functionBlock` (an earlier importer change).
- [x] **No jitter when switching pages** (2026-12-02): a switch used to show an empty editor for a frame, then the page in the editor's default look (sans, unnumbered headings, math as source) until the first compile restyled it. Now `useDocumentSession.open` keeps the old page on screen (read-only) while the next loads and swaps in one synchronous step; each page's looks (preview pages, heading looks, body font, references, block renders with their image URLs) are kept when it's left (`EngineClient.takeLooks`, 8 pages) and restored when it opens again; a page without saved looks stays at `opacity: 0` (focusable, unlike `visibility: hidden`) until a settled compile (nothing left to fetch, so no fallback-font frame) or 400 ms. Frame probe: first visit shows old page → new page in its final look; revisits swap straight into the saved look.
- [x] **Deferred compile in edit mode, blocks rendered on their own** (2026-12-02): with no preview shown, an edit schedules the full compile after a 1.5 s pause (`IDLE_RENDER_MS` in `PageView.vue`) and a `blockRenders` request after 150 ms. The host renders each rendered block (math, raw, call without body) whose source the last full compile didn't draw with `Engine::render_snippet` (main file with `#include "/block.typ"`, the document's preamble before its first block, then the block; cropped by `regions`; last full compile untouched), cached by source (64, LRU), at most 8 per request; the client shows those crops until the next `regions`. References and heading numbers keep the last full compile's text until it runs. Opening the preview and Export PDF/HTML flush the deferred render (`flushRender`), and the host's `pdf`/`html` wait for an in-flight render (`rendering`). Smoke step: an edited display math block re-renders ~0.5 s after typing, before any full compile. Skipped on purpose: exporting only some pages' SVG (`reuse_pages` already exports just the changed pages).
- [x] **Android saves fixed** (2026-12-02): every SQLite write failed on Android ("expected a raw body"), so pages other than the in-memory welcome page opened empty. Android's `WebView` can't give request bodies to Tauri's custom-protocol IPC, so Tauri uses `postMessage`, which turns a `Uint8Array` into a JSON array of numbers; `ipc::body` accepts both now, and `native-store.ts` `replyBytes` accepts a bytes reply as `ArrayBuffer` or number array. Checked on the phone (Android 17): switching pages keeps their content. Android dev on a physical phone: Android 17 blocks apps from the LAN, so use `adb reverse tcp:5174 tcp:5174` and `cargo tauri android dev --host 127.0.0.1`.
- [x] **Portal file dialogs, in-app questions** (2026-12-02): `tauri-plugin-dialog` uses its `xdg-portal` backend (no GTK 3; native KDE/GNOME pickers, works in Flatpak, and no longer crashes next to CEF's GTK 4). rfd's portal backend shows message boxes through `zenity` and answers Cancel when it's missing, so the desktop's yes/no questions (file changed on disk: load / overwrite; unsaved changes on close) moved into the app: `AppDialogs.confirm(message, ok, title)` on a second `ConfirmDialog`, queued so two questions never open the modal twice; `useDesktop` takes it as `options.confirm`. `dialog.rs` / `confirm_dialog` are gone. Checked by hand 2026-12-02: the open/save pickers through the xdg portal. Not checked yet: the three in-app questions.
- [x] **System fonts on desktop** (2026-12-02): the world's fonts are a `typst_kit::fonts::FontStore` (lazy slots: metadata up front, a face read from disk on first use). `mycel-world`'s `system-fonts` feature adds `system_fonts()` (fontdb + fontconfig, as the `typst` CLI finds them) and `add_font_files`; the desktop app enables it, scans once per run on a background thread at startup (`engine::system_fonts`, logged with count and time) and registers the result in every engine. The WASM build has no scan (same store). A family installed on the machine no longer becomes a font-store request. Not done: listing system families in the UI (Fonts panel, template font fields).
- [x] **Mobile layout** (2026-12-02): `layouts/MobileLayout.vue` for phones (one bar: pages drawer, title, star, Edit ⇄ Preview, ⋯; drawer with the workspace menu and page tree that closes on picking a page; split mode shows as edit; editor zoom bar hidden) and `layouts/DesktopLayout.vue` for the rest. Chosen once by device in `useLayoutKind` (`(pointer: coarse) and (max-width: 49.99rem)`, `?layout=mobile|desktop` overrides). Fixed on the way: a hidden sidebar collapsed the page to nothing on narrow windows (two grid rows, page in the `auto` one); wide content made the whole app wider than the screen (`#app` now `minmax(0, 1fr)`); 44 px icon buttons on coarse pointers. Smoke has a phone step (`mobile-drawer.png`, `mobile-preview.png`). Not checked: the Android app itself and iOS Safari.
- [x] **HTML export** (2026-12-02): "Export HTML" in the page menu and the desktop File menu. `Engine::html()` compiles for Typst's HTML target (`typst-html`, experimental `Feature::Html` on in the world's library) → `HtmlOutput { html, diagnostics }`; WASM `html()`, desktop `engine_html`, worker `{type:"html"}`. `utils/htmlExport.ts` adds a reading stylesheet and lists what was ignored. Math is MathML. Pages on the default template keep `<h2>`/`<h3>`, lists and tables; templates whose show rules restyle headings (charged-ieee) export them as styled `<span>`s. Next: publish-to-web from the same output (server milestone).
- [x] **Compile performance review** (2026-12-02, DEVLOG has the numbers). Typst is already incremental (warm edit 2.6 ms + SVG of changed pages at 5,000 blocks); `examples/profile.rs` measures it. Fixed `regions`/`texts` (≈ 10 s each at 5,000 blocks → 17/24 ms, `SpanIndex`) and the preview's inline SVG making every keystroke relayout ~1M objects (`useNearViewport` mounts only pages near the viewport; bench typing p50 40 → 23 ms). The 4.9 s desktop stall is gone (re-measured, see #12). Remaining ≈ 8 ms layerize of mounted pages.

Pulled forward from Milestone 5 (asked for, 2026-12-02):

- [x] **Client plugin system.** A plugin is a Typst package with `[tool.mycel]` in `typst.toml` (`permissions = { http = [hosts] }`, `[[tool.mycel.commands]]` with `name`, `label`, `description`, `call`, `args = [{ name, type, positional, placeholder }]`).
  - **Engine:** `crates/typst-world/src/plugin.rs`: `Engine::plugin_manifest(spec)` (package missing → `Request`, like `template_starter`; `PluginError::NotAPlugin`; hosts must be bare names) . Mycel's own plugins (`plugins/<name>/`) were embedded in the engine until 2026-12-05; now they're fetched at runtime from the app's plugin catalog (see DEVLOG "Plugins at runtime"). WASM `pluginManifest`, Tauri `engine_plugin_manifest`, `EngineCore`/`MycelEngine.pluginManifest` (fetches then retries).
  - **Built-in `@mycel/github-card:0.1.0`:** `#repo-card("owner/name", width: 100%)`, the old inline sample card, now granted `api.github.com`. Both samples use it.
  - **Fetch allowlist:** `withHostAllowlist(fetcher, allowed, onBlocked)` in `@mycel/engine` refuses `request()`s to hosts not allowed (error response `"<host> isn't allowed in this workspace"`) and reports each host once. `engine-host.ts`: `HostAllowlist` (built-in plugins' hosts, read by `prepareEngine`, plus a `permissions` message) and `appFetcher` (the one fetcher both the worker and the native host use). Typst can't tell which package made a request, so a granted host is open to every document in the workspace.
  - **Store:** `Workspace.plugins()/installPlugin/removePlugin` (spec → hosts and commands, kept so nothing is fetched at startup), `allowedHosts()/allowHost/forgetHost`, `observePermissions`.
  - **App:** `usePlugins` (sends `permissions` to every pane's engine, collects `blocked` hosts, `inspect(spec)` via a `plugin` request, built-in manifests via `builtinPlugins`; a change recompiles every pane so refused fetches retry). `PluginsDialog` (page actions → Plugins…): built-in and installed plugins with what they fetch, install by spec (`@preview/…` or a library `@local/…`, offered in a datalist) after reviewing hosts and commands, allowed sites with Remove. `BlockedHostPrompt` (a bar under the header; `#app` grid now has a row for it): "A page wants to fetch data from X" → Allow (workspace) / Not now (session). Plugin commands are `#`/`/` menu items (`pluginCommandItem`): a raw Typst block with the import and the call (`pluginCallSource`), so it renders at once and edits as source.
  - **Block renders of package calls:** a call whose output all comes from a package (the card) drew nothing with a span in the page, so it got no crop. `regions()` now keeps items from other files and, for a range with none of its own, takes the run of them right after the previous block on its page (within 24 pt steps, above the next block; up from the next block when it is first on the page). Of several silent ranges in a row (an `#import` line, then the call) only the last one gets the output. Tests in `tests/regions.rs`.
  - **Fixed on the way:** the highlighted source field lost its block layout (the `div[data-source-view] > .source-field` rules no longer matched once it sat inside `.source-editor`), so short sources showed a narrow field; caught by the smoke alignment check.
  - **Checked:** cargo 149 tests, editor 129, engine 38, store 37, web 29, all typechecks, full `bun run smoke` (new step: Plugins dialog lists the built-in card, `#github` inserts it, a paste fetching `blocked.example` shows the prompt, Allow lists it, Remove forgets it). Not checked: the desktop app (needs a rebuild for the new commands), installing a real Universe plugin (none exist yet).
  - **Not done:** a desktop menu item for Plugins…; per-plugin attribution of requests; the server-side broker (Milestone 5) that will enforce this for shared workspaces.

Multi-file documents and workspace kinds (decided 2026-12-03, design in `docs/PLAN.md` § 9), in this order:

- [x] **Editable sources in the model.** Done 2026-12-03.
  - **Store:** `OpenPage.sources` (`Y.Map<Y.Text>`, doc map `"sources"`) next to `files`. A path is in one of them, never both. `packages/store/src/sources.ts`: `isSourcePath` (typ, bib, yml/yaml, csv, tsv, json, toml, txt, md, xml), `sourceText(path, bytes)` (that extension, ≤ `MAX_SOURCE_BYTES` 1 MB, valid UTF-8 with any BOM kept, else `undefined` so the file stays an asset), `newSource`, `moveTextAssets(page, assets)`. `freePath` takes an optional `taken` check.
  - **Web:** `usePageFiles` keeps its API. `addFiles`/`addUploads` route text files to sources; `read`/`list`/`remove` and the engine sync cover both kinds; `PageFileEntry` has `kind` (`key` is `source:<path>` for sources). `attach` first moves an older page's text assets into sources (`moveTextAssets`; the bytes go at the next collection) and observes `sources` deeply.
  - **Engine:** no change needed. `set_file` already stores `.typ` as sources, and sources reach it as bytes in the `files` message.
  - **Checked:** store tests (58, of which 19 new in `test/sources.test.ts`), web tests (33), store and web typechecks, full `bun run smoke` (folder import with a chapter, zip and `.mycel` round trips, Files dialog, references from a `.bib`, reload).
  - **For step 2:** each source edit resends every page file (`files` replaces them all); add a per-file update message before editing chapters in the rail. Chapters edited as blocks will need a `Y.XmlFragment` kind next to `Y.Text`. The Files dialog caches a source's size by `source:<path>`, so it goes stale once sources can be edited.
- [x] **Files rail.** Done 2026-12-03.
  - **Engine plumbing:**
    - `RenderInput {doc, shown?: {path, main}}`: when a chapter is shown, the editor edits the chapter's blocks and the engine compiles main around it (`/doc.typ`, the chapter at `/<path>`).
    - `rendered` carries `includes` (`utils/includes.ts` `includeOrder`, depth-first, each once), `shownFile`, and the main document's `source` whatever is shown.
    - Per-file `file` messages; source edits are debounced 150 ms, and the shown path is skipped (it goes with each render).
    - Diagnostics, regions, jumps and the cursor resolve the shown file. `jumped.file` names another file of the page, and `PageView` shows it first.
  - **Store:** `Source = Y.Text | Y.XmlFragment`. An included `.typ` turns into blocks the first time it is shown (`useShownFile.toBlocks`, transaction origin `CONVERTING`, so it isn't an edit). `@mycel/editor` `fragmentToJson`/`fillFragment` (`yjs-docs.ts`).
  - **UI (`FilesRail.vue`):**
    - Groups: Document (main.typ ●), Chapters in include order, Not included (dimmed), Sources, Assets.
    - `.bib` rows show an entry count; unused files are marked.
    - Arrow keys, Home and End move between rows; Delete asks first.
    - Footer: Add files…, Remove unused.
    - Folded state is kept in `mycel:files-rail`. The rail sits beside the editor, or above it on phones.
  - **Other views:**
    - `SourceFileView.vue`: a textarea bound to `Y.Text`, with a live entry list for `.bib`.
    - `AssetFileView.vue`: preview and download.
    - `PageFilesDialog.vue` is gone; "Files…" focuses the rail, and on a page without files it picks files to add.
    - `useShownFile` follows the shown file when it is replaced (Load from disk) or removed.
    - Citations re-read after each settled compile, so `.bib` edits reach `@`.
  - **Checked:** web tests (61 with the scan tests), typecheck, smoke ("files rail works", "source files work").
- [x] **Workspace switcher and local folder workspaces.** Done 2026-12-03.
  - **Desktop (`src-tauri/src/project.rs`):**
    - `link_files` table (page, rel, bytes as last read or written).
    - `check_link` also reports Changed when another file of the page changed; the watcher watches those files too.
    - `project_save_file` writes one file. A file changed on disk, or one never read, gets `changed`, and `force` overwrites it.
    - `project_note_files` records the files after an open or reload.
    - `folder_scan` finds projects: a folder with `main.typ` is one project and isn't descended into; every other `.typ` nothing includes or imports is one. Hidden folders, `node_modules`, `target`, `dist`, `build` and links are skipped, with a depth limit of 6 and at most 2,000 `.typ` files.
    - `folder_open` and `folder_write_new` (`create_new`).
    - `inside_real` refuses symlinked folders that lead out.
    - 11 tests.
  - **Save on desktop:**
    - `useDesktop.write` saves every page file through `project_save_file` and asks once about changed ones; this replaces `writeMissing`.
    - Unsaved state covers source edits through `usePageFiles` `filesEdited` / `markFilesSaved`: local edits only, conversions excluded, in memory only (lost on restart).
  - **Web (Chromium, File System Access):**
    - `utils/webFolders.ts` keeps handles in IndexedDB `mycel-folders`; access is asked again from a click ("Allow access").
    - `utils/folderScan.ts` applies the same scan rules (tests mirror the Rust fixture).
    - `useWebFolderFiles` opens a project as a page with its referenced files. Save (page menu or Ctrl+S) writes them back and asks first when a file's modification time changed.
    - The browser can't watch files, so outside changes are only seen at save. Links are kept in `mycel:web-folder-links`.
  - **Sidebar (`SpaceSwitcher.vue`, `FolderProjects.vue`, `useLocalFolders`):**
    - Spaces are Mycel, Local files (only while single files are open) and each folder, plus Add folder… and Remove.
    - Folders are per device (`mycel:local-folders`); the shown space is kept in `mycel:space`.
    - Opening a file switches to the folder that holds it, else to Local files.
  - **Crossing kinds:**
    - "Copy into workspace" replaces "Move into workspace" and makes a new page; the file stays open.
    - "Export to folder…" on workspace pages writes `<title>/main.typ` and its files into a chosen folder (`title 2`… if taken, never replacing).
  - **Not checked in the running desktop app:** folder picking, scan, open, multi-file save and the watcher on chapters. Clippy, cargo tests and the web smoke pass.
  - **Not done:**
    - The folder's own accent colour and the path in the header (plan § 9).
    - A native File menu item for Export to folder.
    - A rescan when files appear in a folder (press Refresh).
- [x] **Whole document mode.** Done 2026-12-03.
  - A bar above the main document offers "Whole document" when it includes chapters. `useShownFile.setWhole` shows main, converts the included chapters to blocks, and stacks a `ChapterEditor.vue` per chapter (in include order, under a divider naming the file) after the main editor.
  - Chapter edits reach the engine as file updates. A preview click in a chapter focuses that chapter's editor, and the divider's name opens the chapter on its own.
  - **Limits:** rendered blocks (math, calls) show their Typst in the stacked chapters; the click scrolls to the chapter, not to the exact block.
  - **Checked:** smoke step "whole document works".
- [x] **Resizable sidebar, files rail and split.** Done 2026-12-03 (not committed yet).
  - `useStoredWidth` + `ui/ResizeHandle.vue`: drag the edge, or focus it and use the arrow keys (Shift for bigger steps), Home/End, Enter or a double click to reset. Kept in `localStorage`: `mycel:sidebar-width`, `mycel:files-rail-width` (px) and `mycel:split-share` (the editor's share of a split pane, in tenths of a percent, 20–80%).
  - Split stays editor + preview inside one pane (one engine, one compile per edit); the divider between them is the new handle. A preview *pane* (own engine, beside the editor) was built and dropped the same day: it compiled twice per edit and made the header status and unsaved dot lag (see DEVLOG).
  - The rail's entry file shows an "entry" badge instead of an accent dot; the dot read as "unsaved" next to main.typ.
  - Fixed on the way: `DocAttrsSync` ignored writes from any other editor on the same page (one module-wide origin), so a template change in one pane (Ctrl+\ on one page) never reached the other. Now one origin per view; test in `packages/editor/test/doc-attrs.test.ts`.
  - Fixed on the way: after Ctrl+S on desktop in Edit mode the page read "unsaved" until the deferred full compile, because `dirty` compares the last compile's source with what was saved. Saving now compiles at once (`useDesktop.write`). Not checked in the desktop app.
  - **Checked:** typecheck, `bun run test` (143 + 38 + 58 + 61), smoke ("resizing works" covers all three handles). The desktop app wasn't run.

Later:

- Fix the known template issues above. Consider `wasm-opt` (binaryen isn't installed) to shrink the WASM.

### Web guidance applied (modern-web-guidance skill)

- `dark-mode`: `light-dark()` tokens with a `prefers-color-scheme` fallback, plus `accent-color` and `scrollbar-color`.
- `component-specific-light-dark-theme`: preview pages use `color-scheme: only light`.
- `toolbar`: the view-mode switcher is `role="toolbar"` + `focusgroup` with a roving-tabindex fallback, using `aria-pressed`. The status live region sits outside the toolbar.
- `form-factor-adaptation`: target sizes of 24 px (44 px on coarse pointers), safe-area insets with `viewport-fit=cover`, and `text-wrap` rules.
- The smoke test also checks keyboard navigation of the toolbar and takes a dark-mode screenshot.
- Rechecked during the Vue/Tailwind refactor: `forms` and `natural-interactions`. Native controls, `enterkeyhint`, visible `:focus-visible` rings, and touch-visible tree actions were kept while moving their styling to utilities.
