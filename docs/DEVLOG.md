# Dev log

Dated, append-only notes: what was tried, measured and learned in each session. Newest first.
`PROGRESS.md` holds the current status and next steps; `PLAN.md` holds the design.

## 2026-12-04

### Desktop updater, app side

- **Key:** `cargo tauri signer generate --ci -p <random> -w ~/.tauri/mycel.key` (password in `~/.tauri/mycel.key.password`, all 0600, outside the repo). The CLI accepts no key without a password.
- **Read in the plugin source (`tauri-plugin-updater` 2.14.1, `src/updater.rs`):** the manifest lookup is `{os}-{arch}-{bundle_type}` (`:46`, `:558`). Linux installs as AppImage, deb (`dpkg -i`) or rpm (`rpm -U`) by the running bundle type (`:1214`), through pkexec/sudo for the packages. The Windows `install` runs the installer and `std::process::exit(0)`s (`:1009`). With no bundle type it falls back to replacing an AppImage, so `update.rs` refuses unbundled builds. `Update` is `Clone`; `download` and `install` are separate, which lets the UI ask about unsaved changes between them.
- **`requireSignedVersion`:** the manifest isn't signed, so without it a crafted one could pair a new version with an old signed build (a downgrade). `tauri build` with CLI 2.12.4 signs with `version:` in the trusted comment (`tauri-cli` `src/bundle.rs:312`, `helpers/updater_signature.rs:169`). `cargo tauri signer sign` by hand doesn't unless given `--app-version` (checked on a dummy file). Nothing is released yet, so it's on from the start.
- **Why `createUpdaterArtifacts` isn't in `tauri.conf.json`:** with a pubkey configured and no `TAURI_SIGNING_PRIVATE_KEY`, `tauri build` stops with an error (`bundle.rs`, read, not run), which would break local and CI builds. It goes in the release workflow once the secret exists.
- **Release workflow + GitHub Releases** (user's choice of host): see PROGRESS 13 › Updater. `scripts/updater-manifest.ts` was checked on fake bundle files (all seven keys right; refuses a tag that isn't the conf version and a bundle without `.sig`). The workflow hasn't run.
- **Going public, prepared** (user: issues only for now, no outside code until CLA vs DCO is decided; Claude triage and `@claude` like Kastio): `CONTRIBUTING.md`, `SECURITY.md` (private advisories), issue forms, `triage.yml` + `.github/triage/` (Kastio's, Mycel's labels and docs; labels created on GitHub), `claude.yml`, `outside-prs.yml` (`pull_request_target`, never checks out the PR; closes PRs from non-collaborators). History scan before going public: no keys, tokens or `.env`/keystore files in 236 commits; old docs name `/home/snoozy/…` paths. Branch protection isn't available on a private repo without GitHub Pro, so it's set after the switch.
- **UI:** the close guard's unsaved-changes question moved into `useDesktop.confirmUnsaved(action)` and serves both Close and Restart. Checks: clippy `-D warnings` (workspace), `vue-tsc`, web tests 74. Not run: an actual update (needs two signed bundles and a served `latest.json`).

## 2026-12-03

### OpenCloud editor: documents sidebar and New in the ⋯ menu

- **Report:** the sidebar button did nothing in OpenCloud. The embed hid the sidebar on purpose (one file) but left the toggle. User's choice: the sidebar lists their documents (over hiding the button, or showing the one-page tree). Mid-task they also asked for "New" in the menu; taken as the editor's ⋯ page menu.
- **Protocol:** host → embed `documents`, embed → host `open`/`create`. The embed can't search OpenCloud itself (no token, and in hosted mode another origin), so the host searches and navigates; navigating also keeps OpenCloud's unsaved-changes prompt in charge. `documents` from before the pinned origin is ignored. Without it the toggle is gone (`AppHeader` `hasSidebar`), so a host that sends no list keeps the old behaviour minus the dead button.
- **OpenCloud side:** search/open/create moved from `Start.vue` to `documents.ts`; `App.vue` takes the wrapper's `space` prop, sends `documents` after `load` for a signed-in user, maps ids back to search hits, and creates next to the open file.
- **New file missing from its own sidebar** (user report): OpenCloud indexes a new file for search shortly after it is written, so the list fetched right after New didn't have it. `App.vue` now always puts the open file in the list (marked current), and while search hasn't found it asks again after 3, 10 and 30 s (cleared on unmount). The index delay is inferred from the symptom, not measured on the server. The user still didn't see the new file, so New now reloads the whole page at the new file's editor route (`location.assign(router.resolve(…).href)`, `documents.ts` `create`) instead of `router.push`. Why the route change alone fell short isn't known; a hypothesis is that the wrapper kept the same `App.vue` and frame, so Mycel never sent a new `ready`. Not checked.
- **Real cause: none of these fixes had reached the browser.** OpenCloud's web service reads app manifests only at startup (its `services/web/README.md`: it "needs a restart to load new applications or changes"). The live `config.json` still named `js/remoteEntry-BrijoV2S.mjs`, which `rsync --delete` had removed, so the user's browser kept running its cached copy (`.mjs` is served with `max-age=604800`). After a restart, `config.json` names the current entry (`remoteEntry-CNdM2Qj4.mjs`, 200). So the reload on New and the relist are unproven fixes for a bug that was never tested against the right build; they stay because they're harmless. Deploys now copy without `--delete` (the old entry keeps working until the restart) and then restart OpenCloud. README updated.
- **File named after its title** (user request: "if not manually renamed"). The embed sends `title { text }` after load, on each full compile and right before `save` (the compile is deferred while typing). The title is the template's `title:` argument, or without a template the first `= heading` (`apps/web/src/utils/headingTitle.ts`). A template without `title:` gives "", because its first heading is usually "Introduction". `typstText` reads only plain strings and simple content; a call with arguments or math gives "", so no name rather than a wrong one. The user noted New can't pick a template yet; templates can still be chosen in the editor afterwards. In `App.vue`, when `isDirty` goes from true to false (a save), the file is renamed with WebDAV MOVE in its folder (`Title (2).typ` when taken), but only if it counts as not named by the user: an "Untitled document" name, the name matching the title the file had when opened, or a name this session gave. Not if `canRename()` is false; failures go to the console only. **No extra wrapper code was needed for the rename:** `AppWrapper` watches the open file's path in `resourcesStore` and, for a same-folder rename with the same extension, updates its resource and `router.replace`s the route without reloading (read in the minified `web-pkg.js`). So the app `upsertResource(renameResource(…))`s and posts `renamed { name }`. The sidebar uses the open file's current name, because search may still have the old one. Checks: unit tests 8 (`heading-title.test.ts`), web 72, embed e2e, and the opencloud e2e with three new checks (title after load, new title before save, `renamed` shows in the header). **Unverified in OpenCloud:** whether a MOVE changes the etag. The wrapper saves with the etag from the last save, so a changed etag would give a 412 on the next save after a rename.
- **Close needed one press per document opened from the sidebar** (user report). OpenCloud's Close doesn't go back in history: `closeApp` pushes the route in the `contextRouteName`/`Params`/`Query` query, and `getEditorRouteOpts` fills those from the current route. Opened from inside the editor, the context was the previous document's editor. `documents.ts` `editorRoute` now passes on the editor's own context when the current route is a Mycel editor route. Type-check, build and e2e pass; Close itself was checked only by reading the minified `web-pkg`. Deployed and restarted.
- **OpenCloud's menus stayed open when clicking the editor** (user report). The design system's `OcDrop` closes on a capture-phase `click` on `document`, and a click inside the editor's iframe never reaches OpenCloud's document. `App.vue` listens for `window` `blur`; when focus has moved into the frame (`document.activeElement` is the frame, checked after a tick), it dispatches a bubbling `click` on the frame element, which counts as a click outside the menu. No protocol change. Not covered by the e2e (its host page isn't `App.vue`); deployed and restarted.
- **Thumbnails** (user request: thumbnails for the files in OpenCloud). Findings: OpenCloud's web client has no hook for an app to supply a file preview; previews come from the server. In 9.2.0 the webdav service makes them for images, `text/plain`, audio covers and GeoGebra (`.ggs`: a PNG read from inside the zip, a hardcoded path). `OC_THUMBNAILS_ADDITIONAL_SOURCE_TYPES` only announces more types, and an unknown type's bytes go to the image resizer as they are. Main adds Tika with mime type mapping (`%%NEXT%%`, unreleased). So Files-list thumbnails for Mycel need an upstream change, or a polyglot trick (PNG bytes first, zip after) that was offered and not chosen. The user's choice: render the thumbnail into the `.mycel` itself. `utils/thumbnail.ts` `pageThumbnail` draws the last compiled page 1 SVG (Typst SVG draws text as paths and inlines images, so no fonts are needed) through a blob-URL `<img>` onto a 512 px canvas on white, and keeps the last PNG by page key. Every `.mycel` writer passes it: the embed's reports, desktop saves, Export. It's stored as `.mycel/thumbnail.png` and named in `mycel.json` `thumbnail`. `.mycel/` is reserved for Mycel's own data (a page's own `thumbnail.png` is untouched) and skipped by `unpackBundle`. Checks: project-files tests 17 (2 new), web 74, embed e2e, and the opencloud e2e (new check: the bytes held at save carry a 512 px PNG, 18 KB for the sample, made under OpenCloud's CSP). Not used by anything yet: next steps are thumbnails in Mycel's own lists (start page, sidebar) and an upstream ask for embedded-thumbnail previews.
- **Linux file-manager thumbnails** (user request, KDE). KIO (6.32 here) runs freedesktop `.thumbnailer` files as "standardthumbnailer" plugins, read from `thumbnailers/` in every XDG data dir, and walks the mime ancestry; GNOME uses the same files. They're enabled by default, but a Dolphin with an explicit `[PreviewSettings] Plugins=` list (this one) needs the id, the file's base name `mycel`, added. Chosen over making `.mycel` a subclass of Krita/ODF types to borrow their zip-thumbnail plugins, which would also have offered "Open with Krita/LibreOffice". `mycel-app --thumbnail <in> <out> [size]` (`src-tauri/src/thumbnail.rs`, run from `main` before Tauri starts) copies `.mycel/thumbnail.png` out with the `zip` crate (9.9, deflate only, flate2's rust backend), capped at 8 MiB and checked for the PNG signature. `linux/mycel.thumbnailer` goes to `/usr/share/thumbnailers/` in the deb and rpm, next to the existing mime XML. The web side now stores the PNG uncompressed (`[png, { level: 0 }]`) so readers without inflate (a future macOS Quick Look extension) can take it as is; older files are deflated, which the Rust reader handles. Checks: 7 Rust tests (stored, deflated, missing, not PNG, not a zip, args), clippy clean, project-files 17. The release binary copied a test bundle's PNG byte for byte, and exits 1 on a non-zip. Installed locally for the user (`~/.local/share/thumbnailers/mycel.thumbnailer` pointing at `target/release/mycel-app`, plus `mycel` added to Dolphin's list); the user confirmed the thumbnail shows in Dolphin (KDE Plasma 6.8, Wayland). macOS (a Quick Look thumbnail extension in the app bundle) and Windows (`IThumbnailProvider`) are not done.
- **CI on pull requests** (user request; there was only the tag-triggered release build). `.github/workflows/ci.yml`: a Rust job (WebKitGTK packages, `clippy -D warnings`, `cargo test`, `-j 4` on the 4-core runner; a placeholder `apps/web/dist` so the Tauri app compiles without the web build) and a web job (Bun 1.4.5, wasm-bindgen 0.2.130 as in the release workflow, `build:wasm` + `fonts`, `bun run test`, `apps/web` build + `e2e/embed.ts` + `e2e/csp.ts`, then the OpenCloud app's `check:types`, `build`, `test`). The e2e scripts read `CHROMIUM`, set to the runner's `/usr/bin/google-chrome`. `smoke` and `offline` are left out (they need a running server). First run: the web job passed in 9 min; the Rust job ran out of disk building the tests (clippy had passed). Fixed by deleting unused SDKs from the runner (dotnet, Android, GHC, CodeQL) and building without debug info (`CARGO_PROFILE_DEV_DEBUG=0`, `CARGO_PROFILE_TEST_DEBUG=0`).
- **Dark Reader made app.getmycel.dev leak** (user report, Zen/Firefox). The user's profile: the tab's main thread busy 100% of 13 s and its process growing ~12 MB/s (1115 → 1275 MB). Every sample is a MutationObserver callback: ~70% Dark Reader's `deepWatchForInlineStyles` → `overrideInlineStyle` → `setStaticValue` (`style.setProperty`/`setAttribute`), ~20% ProseMirror's DOM observer `flush` → `updateChildren` re-rendering nodes (and Tiptap's task-item node view rebuilt). Each re-renders after the other's DOM writes. Not reproduced headless (Chromium or Firefox 161 with Dark Reader 4.9.136, welcome and IEEE pages: Dark Reader styles the page once and stops), so the trigger is something in the user's document with an inline `style`/`color` (a tinted heading look, a colour mark). Fix: `<meta name="darkreader-lock">` in `index.html` and `embed.html`; Dark Reader then never applies itself (`isDRLocked`, its `inject/index.js`), checked in headless Firefox (9 Dark Reader styles on the live app, 0 on the build). Mycel has its own dark theme, so nothing is lost but Dark Reader's restyle of a light-themed system.
- **Heading flashed unstyled after Enter** (user screencast). Enter at the end of a heading made it show for ~100 ms in the editor's default heading style (large, bold, upright) instead of the template's look, until the next compile set the looks again. The looks are node decorations, and `DecorationSet.map` drops a node decoration when a step inserts at the node's edge, which is where Enter's split goes. `HeadingLookExtension` now keeps each look with its heading's position, maps the positions (`mapResult(pos, 1)`, dropping deleted ones) and draws the decorations again on every doc change. Test: `references.test.ts` splits at a heading's end (failed before, passes now). Editor 144 tests, tsc and vue-tsc clean.
- **Release 0.1.0** (user request). Versions bumped from 0.0.1 (workspace, tauri.conf.json, apps/web and packages), tag `v0.1.0`: the release workflow built all seven desktop bundles into a draft release in 25 min (Windows alone 24), CI green. Release notes written from the whole history. The workflow is now "Release": actions on Node 24 (`upload-artifact@v7`, `action-gh-release@v3`), an `android` job (JDK 21, NDK 28.2 via sdkmanager, `tauri android build --apk --target aarch64`, signed from secrets; a tag fails without them), and hand runs take `tag` (add to an existing release with `gh release upload --clobber`) and `only` (all/desktop/android). New Android release key (alias `mycel`), see PROGRESS.
- **The bundled editor was cached for a week too.** `editor/embed.html` is served with `max-age=604800`, so after a deploy a browser could keep the old editor, even with the app's new entry loaded. `scripts/copy-editor.ts` now writes `editor/version.json` (16 hex chars of the SHA-256 of `embed.html`, whose asset names follow their contents). `App.vue` fetches it with `cache: 'no-cache'` on open and frames `embed.html?v=<version>`; the frame waits for it (`frameReady`). If the fetch fails, the editor loads without `?v=`. The e2e reads the version and loads the same URL.
- **Deleting the open file** (user request: show something other than the gone file). The wrapper calls a callback registered through `register:onDeleteResourceCallback` instead of closing the app; `App.vue` registers one that goes to the start page (`mycel-start`: the document list and New). On a public link (no signed-in user, so no start page) it closes as OpenCloud would. Type-checks and e2e pass; not tried in OpenCloud yet.
- **Checks:** opencloud e2e 21 + 2 pass (new: no toggle without a list; the list shows with its toggle; clicking the current document sends nothing and another sends `open {id}`; New in the sidebar and the ⋯ menu send `create typ` then `create mycel`). `apps/web` embed 13, unit 64, smoke pass; both vue-tsc clean. **Unverified in OpenCloud:** that the wrapper's unsaved prompt fires when switching between two files of the same route (route update rather than leave).

### Files rail: bundled packages as one row

- **User:** package files (`packages/mycel/github-card/0.1.0/lib.typ`, `typst.toml`) listed under "Not included" and "Sources" looked wrong. They're still page files (the engine reads them from `/packages/…`, and `exportBundle` writes them back), but the rail now groups them: a **Packages** group, one row per `packages/<ns>/<name>/<ver>/` folder labelled with its spec, "bundled", "Not used" when the compile read none of its files. The row can't be opened; deleting it (or "Remove unused") deletes all its files. `ask` now takes rows, so the count and the confirmation name packages, not file paths.
- **Checks:** opencloud e2e asserts the rail shows `@local/greet:0.1.0` and no `packages/` path (passes); `bun run smoke` passes; vue-tsc clean. Synced to the self-hosted OpenCloud.

### Bundled package files read as "Not used"

- **Seen in OpenCloud** (user's screenshot, "Welcome to Mycel.mycel"): the files rail marked `packages/mycel/github-card/0.1.0/{lib.typ,typst.toml}` "Not used" although the card rendered. Not OpenCloud-specific: any opened `.mycel` that carries packages shows it.
- **Cause:** `record_read` only counted project-root ids. A package import reads `@ns/name:ver` ids, which counted as a used *package*; the bundled copy under `/packages/…` that actually served the bytes never reached `files_read`.
- **First fix missed `lib.typ`:** recording inside `bundled_package_file` caught `typst.toml` only, because parsed package sources are cached in `package_sources` and later reads skip `package_file`. Now `record_read` maps a package id to its bundled project file (`bundled_package_id`) on every read. The new test (`files_read_should_include_the_bundled_package_files_a_compile_used`) caught this, and checks a second, cached compile too.
- **Checks:** opencloud e2e gained a bundled `@local/greet` package and a "no file reads Not used" check; it failed on the old engine and passes on the new one. clippy clean, `mycel-world` tests pass, `bun run test` 143 + 38 + 58 + 64, `e2e/embed.ts` pass. Rebuilt and synced to the self-hosted OpenCloud.

### OpenCloud app: app drawer entry and start page

- **The drawer is an extension, not `appInfo`.** Current OpenCloud apps return `extensions` with an `AppMenuItemExtension` (`type: 'appMenuItem'`, extension point `app.runtime.header.app-menu`); `ApplicationsMenu.vue` renders `path` as a router link. Modelled on `web-app-notes` in web-extensions, whose own overview page is still a placeholder, so there was no list page to copy.
- **The landing page was the user's choice:** a document list from OpenCloud's search plus New buttons (over New buttons only, or the full Mycel app with its browser-only workspace).
- **Search term** copies what OpenCloud's search bar builds (`useSearch.buildSearchTerm`: `name:"*term*"`, groups with `OR`), so `(name:"*.typ" OR name:"*.mycel")`; results are filtered again on the real extension.
- **Gotcha:** the app build shares `vue`, `vue3-gettext` and `@opencloud-eu/web-pkg` with OpenCloud, not `vue-router`, so `useRouter` from `vue-router` would bundle a second copy whose injection key finds no router. web-pkg exports `useRouter`.
- **Not verified logged in:** the page, the search on this server and New were only type-checked, built and served. The existing e2e (15 + 2) still passes.

### OpenCloud app: `.mycel` files

- **AppWrapper can load bytes.** `AppWrapperRoute(App, { fileContentOptions: { responseType: 'arraybuffer' } })` makes `currentContent` an `ArrayBuffer`, and the save task passes `currentContent` straight to `putFileContents`. The option is per route, not per extension, so `.mycel` gets its own route (`mycel-bundle`). OpenCloud's runtime keeps a route name that already starts with `<appId>-` as is (`announceRoutes` in `web-runtime/src/container/api.ts`), so the extension's `routeName: 'mycel-bundle'` resolves.
- **`isDirty` is `currentContent !== serverContent`**, by identity. A string compares by value, but every `ArrayBuffer` that crosses `postMessage` is a new object, so "unchanged" would read dirty. `App.vue` keeps the loaded buffer and emits it again when Mycel's bytes are byte-equal. It must not transfer that buffer to the frame (it is the wrapper's `serverContent`); `postMessage` copies it.
- **Re-zipping on every compile** was fine for a small document; the main cost is `requestPackages` plus `zipSync` of the packages it carries. Not measured on a large bundle.
- **Review caught two save races (advisor) the first test missed.** Reports were numbered and an older one dropped when a newer started, so a compile-triggered report could make `save()`'s own report return without posting, and `save` went out before its bytes. And every compile after Ctrl+S sent a fresh `ArrayBuffer`, which the wrapper reads as a new edit (unsaved right after saving, and a second autosave). Now reports queue in order, and a compile-triggered bundle is skipped when its text and file list (`path` + `key`) match the last one sent; a save always sends. The test now snapshots the bytes the host holds when `save` arrives and waits 3 s for any late `changed`.
- **Test gotcha:** "no `dot.svg` in the page text" as a not-found check failed: the files rail lists the file by name. The check now looks for "not found".
- **Measurements:** opencloud `bun run test` 15 + 2 checks pass (new: `.mycel` opens, compiles with its SVG, no change on open, the bytes held at `save` are a zip with the edit, the SVG and `mycel.json`, no change after the save); `apps/web` `e2e/embed.ts` 13 and unit tests 64 pass; both `vue-tsc` clean. The build is synced to the self-hosted OpenCloud's apps folder (no restart); the OpenCloud UI path is untried.
- **Open edges:** a hosted Mycel (`config.url`) on an older build ignores `load { bytes }`, so a `.mycel` opens blank there; a 0-byte `.mycel` made with New and never saved won't open in the desktop app (`unpackBundle` unzips unguarded).

### OpenCloud app: Mycel bundled, no Mycel host

- User asked to ship the WASM in the extension so no Mycel host is needed. Kept the iframe (the embed
  protocol and isolation from OpenCloud's module federation stay as they are). The app now serves Mycel's
  embed build from its own folder, `/assets/apps/mycel/editor/embed.html`. OpenCloud's web server serves
  any file in an app folder, with Content-Type from the extension (`.wasm` → `application/wasm`).
- Relocatable build: Vite `base: "./"` covers JS/CSS, but `fetch("/fonts/…")` in the worker and the font
  CSS did not. `appUrl()` resolves `fonts/…` against `new URL("../", import.meta.url)` in mode `embed`
  (bundled modules live in `assets/`). A literal `new URL("…", import.meta.url)` is rewritten by Vite as
  an asset import, hence the constant.
- OpenCloud's default CSP (`services/proxy/pkg/config/csp.yaml`) has `script-src 'self' 'unsafe-inline'`.
  Without `'wasm-unsafe-eval'`, `WebAssembly.instantiateStreaming` in the worker throws a CompileError, which
  the editor shows. Puppeteer saw no console message for it and the documents' `securitypolicyviolation`
  listeners saw nothing, so the negative test reads the editor's text instead. Workers fall back to `child-src 'self'`, which allows them.
- Same origin as OpenCloud means a `request()` to OpenCloud's own host would carry the session cookie. The
  fetcher now refuses the page's own hostname (`refusingOwnHost`, `src/own-host.ts`, unit-tested with a
  non-loopback host since every e2e runs on localhost, the exception) and sends `credentials: "omit"`.
  The test finds the chunk holding `../editor/embed.html` in `dist/js` and resolves against it, so a build
  that moves the chunk fails the test. The built code keeps a native `new URL(p, import.meta.url)`.
- Test (`integrations/opencloud/e2e/bundled.ts`): a Bun server mimics the apps route and the CSP merge. The only
  stray request at first was Chromium's `/favicon.ico` for the stand-in host page (given a `data:` icon).
- Size: `dist/` is 46 MB (engine 26 MB, fonts 21 MB of which the font store is 11 MB). Not trimmed: the user's call.
- Re-ran after the `app-url` change: `apps/web` smoke, embed (13), CSP, offline and unit tests
  (143 + 38 + 58 + 64) pass.

### OpenCloud app: Mycel in an iframe

- Looked at opencloud-eu/web-extensions. Editor apps are `defineWebApplication` packages:
  `appInfo.extensions` maps a file extension to a route wrapped in `AppWrapperRoute`, which hands the
  component `currentContent`, `isDirty`, `isReadOnly`, `resource` and `applicationConfig` (from the app's
  `manifest.json` `config`, or `apps.yaml`) and takes `update:currentContent`, `save` and `close`.
  The props were checked against `web-pkg` 8.3.0's `AppWrapper.vue.d.ts`. draw.io frames
  embed.diagrams.net and talks over `postMessage`. We did the same rather than run the WASM engine inside
  OpenCloud, which would mean bundling 24 MB of engine into OpenCloud's module federation.
- The extension SDK's Vite build runs under Bun as is (`bun install && bun run build`, 0.2 s).
- Gotchas:
  - Cloudflare `_headers` *joins* headers from overlapping rules, and two CSP headers are both enforced,
    so `/embed` must detach the `/*` CSP with `! Content-Security-Policy` before setting its own.
  - Workers assets 307-redirects `/embed.html` to `/embed`.
  - draw.io compares `event.origin` with the configured URL itself, which breaks when the URL has a path;
    we compare with `new URL(url).origin`.
- Engine-host race found through the embed: the blank page's render asked for the font store's Inter, and the
  imported file's render replaced it. The replaced render kept fetching but its passes are never posted, and
  the newer render had already settled without the font, so nothing compiled again until the next keystroke.
  Fix: after a replaced render that fetched (more than one pass) finishes, if the newest render has settled,
  run it again.
- The service worker plugin's `generateBundle` ran before Vite's HTML plugin removed the empty per-page entry
  chunks, so with two inputs the precache list named two files that don't exist (`enforce: "post"` fixes it).

## 2026-12-02

### Image item: pick from the page's images

- The block menu's Image item went straight to the file chooser. Now, when the
  page already has image files (`assets/…` or others like `fig.png`), it opens
  `ImagePicker.vue` (PageView): thumbnails of those images, the first one
  focused, arrow keys between them, "Upload new…" for the file chooser, Cancel.
  Picking one inserts it again (no new bytes). No images → file chooser as
  before. `EditorSessionOptions.pickImages` is the hook. Gotcha: the list must
  be rendered (`await nextTick()`) before `showModal()`, or the dialog's
  initial focus lands on Cancel.

### Rendered blocks flickered while typing elsewhere

- Not a compile-scope problem: a crop is a slice of its page's SVG, so any
  edit on that page gives every crop on it a new object URL, and swapping the
  `<img>` showed it blank while decoding. `showRender` (block-render.ts)
  builds the new rendering off-screen, awaits `img.decode()`, then swaps
  (latest wins; dropped if the source editor replaced the content); stale page
  URLs are revoked 5 s later instead of at once. Smoke watches the plugin and
  math crops while typing in the title: without the fix 2 of 2 swaps showed an
  unloaded image, with it none.
- Incremental compilation itself (the user asked) is already Typst's comemo
  plus `Source::replace`; a phase breakdown of the 5,000-block warm compile
  (~530–670 ms) is the next step before splitting `/doc.typ` into chunks.

### Menus by scope, Library dialog, contents panel

- The ⋯ page menu had grown to ten items of three scopes. A Fable review
  (read-only, re-checked against the code after the screenshots in
  `screenshots/` turned out stale) and Outline's layout agreed: give the
  workspace a menu on the brand. `commands.ts` is now the one list of
  commands (ids = the desktop menu's ids, label, scope, shortcut hint);
  `menuItems(groups)` builds menus with separators (`MenuItem.separatorBefore`,
  `keys`). Page ⋯: Template options…, Files… | Export PDF, Export .typ |
  Delete page…. "Mycel ▾": Library… | Keyboard shortcuts, About. Star is a
  toggle after the title. `onPageAction` is gone; everything runs through
  `onMenuCommand`, which the desktop menu already used (its "pdf"/"options"
  vs "export-pdf"/"template-options" mismatch is gone). File › Library… added.
- `MissingFontsNotice`: a bar under the header when the page names fonts
  nobody has, with Add font… (Library › Fonts). Shares the `.app-notices`
  grid row with the blocked-host prompt.
- Library dialog and contents panel were built by two parallel subagents
  (see PROGRESS). Hot-reloading the app while three of us edited it stacked
  copies of the header in the user's window; a fresh load had one.

### Escape in a source field added an empty line

- `SourceView.close` always moved the caret below a block and inserted an
  empty paragraph when the next block wasn't one, for Escape and blur too.
  Now: Escape restores and selects the node (no document change), blur
  commits and leaves focus alone, Mod-Enter commits and continues below
  (reusing an empty paragraph). Smoke checks the block count after Escape.

### Client plugin system (Milestone 5, pulled forward)

- Decisions with the user: fetches go to an allowlist and the app asks about
  unknown hosts (per workspace); the GitHub card is built in as
  `@mycel/github-card`, shipped in the engine like `@mycel/sdk`.
- Built-ins are ordinary packages inserted into each `MycelWorld` at
  construction, so `package_bytes`, inspect and compile need no special case
  (unlike the virtual SDK, whose files change between compiles).
- typst-syntax's `PackageManifest.tool.sections` holds `toml::Table` from
  its own `toml` version; `try_into` works, but don't name the error type.
- Moving the card into a package removed its crop: every item it draws has a
  span in the package. Fixed in `regions()` with a "foreign items after the
  previous block" fallback (see PROGRESS). Worth knowing for any template
  function rendered in the editor.
- `:is(> .a, > .b > .a)` is invalid CSS (no leading combinators inside
  `:is`), and an invalid selector drops the whole rule.

### Block renders: doubled caption, black boxes

- A table figure's crop also showed its line from the list of tables: an
  outline entry repeats the caption with the original spans, and `regions()`
  took every drawn item in the range on every page. `collect` now skips items
  between an `OutlineEntry`'s `Tag::Start`/`Tag::End` (test
  `regions_should_skip_the_list_of_tables_copy_of_a_caption`; it failed with
  two rects before the fix).
- Dark-mode crops showed as black boxes in WebKitGTK (math, the GitHub card, a
  table), not every time: they relied on `mix-blend-mode: screen` over the
  inverted page, and WebKitGTK sometimes composites the image on its own layer
  with nothing behind it. Crops now use the page SVG without its white paper
  (`withoutWhitePaper`, the first `<path fill="#ffffff" …>` after `<svg>`), so
  dark mode only inverts. Checked in WebKitGTK MiniBrowser, dark: the card is
  transparent. Coloured template paper is kept and marked `data-opaque`.
- Heading numbers flickered while typing (user's screencast: "2.1" gone for
  ~0.5 s, the line jumping sideways). The number was the printed heading minus
  the editor's *current* text; once the user typed ahead of the compile the
  printed text no longer ended with it, so the number was dropped until the
  next compile caught up. The host now sends each heading's text as compiled
  (`own` in the `regions` message) and the number is printed minus that (the
  widget and the Contents list). Test
  `should_keep_the_number_while_the_user_types_ahead_of_the_compile`.
- Function-block editing is source-first (user: the arguments form is clunky:
  one-line inputs for a multi-line `table(...)` and a `res => box(...)`
  closure). A rendered body-less call becomes a raw Typst block with its call
  laid out per argument and the editor open; edits go live (300 ms), Escape
  restores. Kept rawTypst instead of re-importing into a `functionBlock`: it
  keeps the user's formatting verbatim and avoids a flash while the new node
  waits for its render. Also: WebKitGTK has no `field-sizing: content`, so the
  textareas never grew there; now grown by script.
- Syntax highlighting in source fields: `mycel_doc_model::highlight_html`
  (`typst_syntax::highlight_html`, `parse_math` for math) exposed as WASM
  `highlightTypst`, Tauri `engine_highlight`, `EngineCore.highlight` and a
  `highlight`/`highlighted` worker message. `SourceHighlight` draws the HTML
  in a `pre` under the textarea (transparent text, explicit caret colour,
  shared metrics and scrollbar gutter). Colours lag typing by one engine
  round trip; text and caret never do.
- The gap between "Tasks" and its list (user's screenshot) doesn't reproduce on
  a fresh Welcome page, in Chromium or WebKitGTK (12 px both); probably
  something in that stored page.

### Milestone 1 #12 (part): window state and shortcut audit

- Window state via `tauri-plugin-window-state` (2.x; 3.0 is for Tauri 3).
  Verified by resizing with `xdotool windowsize`, closing through a KWin script
  and relaunching.
- A subagent audited every shortcut (menu, Tiptap 3.35.1 defaults, app
  listeners). Real conflict: Ctrl+Shift+S (Save As vs strikethrough); fixed by
  moving strikethrough to Mod-Shift-x. Layout fixes for Ctrl+/ and Ctrl+\.
- Driving the app: on KDE Plasma Wayland, XWayland ignores `xdotool` focus and
  keys. A one-shot KWin script (`qdbus6 org.kde.KWin /Scripting
  org.kde.kwin.Scripting.loadScript <file> <name>`, then `Script<id>.run`)
  activates or closes the window; keys still need uinput (`ydotool`) or
  WebDriver. Launch under X11 with `WEBKIT_DISABLE_DMABUF_RENDERER=1
  GDK_BACKEND=x11` so `xdotool`/`import` can find and screenshot the window.
- Checked: editor tsc + 122 tests, web vue-tsc + 25 tests, clippy, full
  `bun run smoke` (Chromium).

### Real-input checks with ydotool, and the stall

- `ydotoold` (started by the user, socket `/run/user/1000/.ydotool_socket`)
  sends real keys; focus the window first with the KWin script. Keycodes are
  layout-independent, so on a Nordic layout key 53 is `-` (Ctrl+"/" zoomed out)
  and `/` is Shift+7. Results are in PROGRESS #12: every shortcut fix behaves in
  WebKitGTK; the Save As accelerator wins over the webview.
- Pointer: absolute moves need a flat profile on the ydotool device (set over
  KWin D-Bus) and coordinates in KWin logical pixels. Clicks landed only after
  raising Mycel; one sequence maximized the window. Gave up on drag and drop.
- `?bench=5000`, release, native engine, WebKitGTK, two clean runs:
  keystroke p50 10 / p95 18–19 / max 4,936 and 4,927 ms; `keystrokeSync` max
  4,881 / 4,882 ms. The stall is synchronous and deterministic. A third
  relaunch didn't post a result (the app was still closing).

### Milestone 1 #11: desktop CSP

- Read Tauri 2.12.7's `manager/mod.rs` and `protocol/tauri.rs`: the CSP header is
  attached only to assets served by the `tauri://` protocol; desktop dev loads
  `devUrl` directly (only mobile dev proxies), and `csp()` uses `devCsp` or `csp`
  only for those assets. Tauri adds a nonce to `script-src` and `style-src`,
  which disables `'unsafe-inline'`, hence `dangerousDisableAssetCspModification:
  ["style-src"]`. It doesn't add `ipc:` to `connect-src` itself.
- `cargo tauri dev --config '{"build":{"devUrl":null}}'` still loaded
  localhost:5174 ("connection refused" in the window); a real check needs
  `cargo tauri build`. Also: `--config` must come before `--` (after it, cargo
  gets it); `pkill -f target/release/mycel-app` kills the calling shell (use
  `pkill -x mycel-app`); under `GDK_BACKEND=x11` WebKitGTK needs
  `WEBKIT_DISABLE_DMABUF_RENDERER=1` or the page stays blank (GBM errors).
- Results: Chromium `e2e/csp.ts` clean, and fails as expected with
  `script-src 'self'` (engine times out) and `img-src 'self'` (thumbnails named);
  production self-test in WebKitGTK `cspActive: true`, 10/10 steps, no violations.

### Android: build without keystore.properties

- The release `signingConfigs` block threw at configuration time when
  `keystore.properties` was missing, failing every build (debug too) on a fresh
  clone or CI. It is now created only when the file exists, and release uses it
  through `findByName`. Checked both ways with the manifest tasks;
  `signingReport` shows release on the `upload` key when the file is there.

### Milestone 1 #10: desktop file handling

- Close guard checks every pane (two-page split made the old focused-pane check
  miss the other page).
- Linked-file compare-on-open and watching (`watch.rs`, notify-debouncer-mini
  0.8) and Open Recent (`recent.rs`) were built in parallel by two subagents in
  the same tree, then reviewed together. Their real-filesystem watcher tests
  cover an editor-style rename-over (emits) and Mycel's own `save_linked`
  (silent within 1 s).
- Checked: `cargo clippy -p mycel-app --all-targets -- -D warnings` clean,
  `cargo test -p mycel-app` 55 passed, web `vue-tsc` clean, `bun test` 25 passed.
  Not run in the GUI.

## 2026-12-01

### Android release signing Gradle fix

- Moved the Tauri Android release signing configuration from the project-level
  `build.gradle.kts` into `app/build.gradle.kts`, where AGP expects
  `signingConfigs` and `buildTypes`.
- Added explicit checks for `keyAlias`, `password`, and `storeFile` in
  `keystore.properties`, plus `~/` expansion for the keystore path.
- Verified `:app:processUniversalReleaseMainManifest` succeeds. A direct
  `assembleDebug` invocation reaches the Rust tasks but cannot proceed outside
  a Tauri session because `.tauri/cli-options-server.json` is absent.

## 2026-11-29

### Editor UX C: function-block arguments

- `functionNodeView` (`packages/editor/src/function-view.ts`): header button shows the call
  (`#figure(caption: [A])`, `formatCall`); click opens a form (function name, argument rows with
  name/value/remove, Add/Cancel/Done). Native validation: name `pattern` (dotted Typst identifier),
  value `required`; Enter submits via implicit form submission (IME-safe natively), Escape cancels.
  `contentDOM` is the editable body; `ignoreMutation` ignores everything outside it.
- Slash menu: "Function call" (empty name → form opens at once) plus `#name` items for functions already
  used in the document (scanned only while the menu is open, max 20).
- UX fix: committing a block source atom (math, raw Typst) now moves the caret into an empty paragraph
  below (reused or created). Before, the atom stayed selected and the next Enter reopened its editor.

### Editor UX B: slash menu

- `SlashMenu` extension + `SLASH_ITEMS` (`packages/editor/src/slash.ts`), framework-free: the plugin
  tracks `/query` in an empty paragraph (cursor at end, ≤ 30 chars), filters (all words must match label,
  id or keywords), handles ArrowUp/Down, Enter/Tab, Escape (dismissed until the text changes) and sets
  combobox ARIA (`aria-expanded`, `aria-controls`, `aria-activedescendant`) on the editable.
- Vue popup in `App.vue`, positioned with `coordsAtPos`. It must live **outside** the panes:
  `contain: strict` makes the pane the containing block for `position: fixed` and clips it.
- Math/Typst items insert an empty atom whose node view opens its editor immediately.
- Bug fixed on the way: Enter after a labelled block copied `label` (and `id`) to the new block, so
  Typst would see a duplicate label. Global attributes now use `keepOnSplit: false` for both.
- No image item yet (needs an upload or URL flow).

### Editor UX A: editable math and raw Typst

- `sourceNodeView` (`packages/editor/src/source-view.ts`): framework-free DOM node view for the four
  source atoms. Button shows the source (`$..$` for math); click or Enter on a selected atom opens an
  auto-growing textarea (`field-sizing: content`). Escape cancels; blur, Mod-Enter (and Enter for inline)
  commit, IME-safe (`isComposing`/`keyCode 229`). Committing an empty inline atom deletes it.
- Input rules: `$a^2$` → `mathInline` (custom `InputRule`: Tiptap's `nodeInputRule` replaces only the
  capture group and would leave the `$` delimiters), `$$ ` on an empty line → `mathBlock`.
- Smoke test covers the inline rule, click-to-edit and Ctrl+Enter on display math. `$$ ` and raw Typst
  editing are only checked by hand/typecheck so far.

### Spike (c): Tauri 2 on Android

- `apps/desktop-mobile` wraps `apps/web`; debug APK (x86_64, 69 MB) runs in the `Medium_Phone` emulator.
- The editor and the WASM engine work in the Android WebView: the sample (IEEE template from Typst
  Universe, math, plugin card) compiles in ≈3 s.
- Typst packages are now fetched straight from Typst Universe (it sends CORS headers); the Vite proxy is gone.
- The first session crashed (OOM) running the emulator next to everything else. The emulator now runs
  headless in an 8 GB systemd scope; see the memory gotcha in `PROGRESS.md`.

### Spike (d): typing latency and compile speed

Bench mode: open the demo with `?bench=N` (`apps/web/src/bench.ts`). It generates N blocks, times the
compile, then types 200 characters via `execCommand("insertText")` (60 ms apart) and times each one until
the next paint. Results are appended to `apps/web/bench-results.jsonl` by a dev-only Vite middleware.
Chromium: `bun e2e/bench.ts 5000` (optional `STYLE=<css>` injects CSS). WebKitGTK: in `apps/desktop-mobile`,
`cargo tauri dev --config '{"build":{"devUrl":"http://localhost:5174/?bench=5000","beforeDevCommand":""}}'`.

| 5,000 blocks (411 KB .typ) | Chromium 158 (headless) | WebKitGTK 2.54 (Tauri) |
|---|---|---|
| Keystroke p50 / p95, before fix | 78 / 129 ms | not measured |
| Keystroke p50 / p95, with `contain: strict` | 23 / 26 ms (frame-pacing floor; 100 blocks also 23) | 7 / 19 ms, one 2.4 s stall |
| JS work per keystroke p50 | 2.7 ms | 2 ms |
| WASM compile cold / warm | 815 / 497 ms | 796 / 547 ms |
| `getJSON` + `structuredClone` per render | 15 + 13 ms | ≈1 ms timer resolution |

Native compile of the same file (process + fonts + PDF): ≈420 ms, so WASM is roughly 2× slower.

- **Cause of the slow typing:** each keystroke re-laid out the preview pane (hundreds of SVG pages).
  `contain: strict` on `.editor-pane`/`.preview-pane` fixes it; `content-visibility` on blocks doesn't help.
- **Open:** the single 2.4 s stall in WebKitGTK is unexplained (GC? the render landing?). Investigate
  before trusting WebKitGTK p99. Compiles of ~0.5 s at this size argue for incremental/partial rendering
  later. The Tauri desktop debug build peaks at ~6 GB, so run it in a capped scope.

## 2026-11-30

### Native Shell (NSH) evaluation and spike

- **What:** evaluated NSH 0.7.2 (nsh.dev, Longbridge, Apache-2.0) as an alternative shell. Details are in `options/nsh.md`.
- **Spike:** in `.spikes/nshtest/` (git-excluded). A native `RichEditor` with `StarterKit` feeds an nshm crate that calls `mycel-doc-model::to_typst` and `mycel-world::Engine::compile`. The SVG pages show in `<Image>` via data URLs.
- **Result:** it worked headless (`nsh test`) and in the GTK window.
  - StarterKit's JSON serialized unchanged.
  - Timings (headless, small doc): compile + SVG 1–6 ms warm, round trip 3–10 ms.
- **Build cost and gotchas:**
  - Cold Rust builds take about 2.5 min each, and `target/` reached 8.5 GB (see `options/nsh.md`, "Build cost").
  - Build outside tmpfs `/tmp`: it hit the quota.
- **Untested:**
  - Custom nodes and node views.
  - Collaboration with `yrs` and remote cursors.
  - Mobile and web targets.
  - Large-document latency.

### Click-to-block in the preview (next step D)

- **Flow:** a click on an SVG page is converted to points (`viewBox` units) and sent to the worker.
  1. `Engine::jump_from_click` uses `typst_ide::jump_from_click` on the last good document.
  1. A `/doc.typ` offset goes through `blockAt` with that render's spans.
  1. The editor selects the block (caret at its start; node selection for atoms), smooth-scrolls it to the centre, then flashes it with a decoration.
- **Not jumps to a block:**
  - Clicks on template output (the title from `charged-ieee`) land in the package, so they don't jump.
  - Links open in a new tab, and internal links scroll the preview.
- **WASM size:** 25.4 MB raw, 6.3 MB brotli. `typst-ide` added ~1 MB raw.
- **Tests:**
  - 6 Rust tests (`crates/typst-world/tests/jump.rs`) and 3 engine tests, including one through WASM.
  - 5 editor tests (`reveal.test.ts`).
  - A smoke step clicks glyphs until one reveals a block (it reveals "Introduction") and saves `web-jump.png`.
- **Found:** `mycel-app` isn't clippy-clean on Rust 1.99. The errors are pre-existing and noted in PROGRESS.

### Template functions and the options form (Milestone 1)

- **Introspection:** `typst_ide::analyze_import` imports the package as `#import "<spec>"` would. For each exported function it reads:
  - The parameters from `Func::params()`. A named default is read back as source text (`[Paper *Title*]`), because `repr` would lose the markup.
  - The docs from the `///` lines above the `let`.
- **Request loop:** requests are collected like `compile`, so a package's own dependencies get fetched too (`basic-resume` pulls in `scienceicons`).
- **Checked on real packages:**
  - charged-ieee: `ieee` with 8 params.
  - touying: dozens of documented helpers.
  - basic-resume: `edu`, `work`, `resume`…
- **Bug found while wiring the dialog:** a deep Vue `ref` for the template attribute put reactive proxies into the ProseMirror doc. The next `postMessage` threw `DataCloneError` inside the debounce timer, so saves silently didn't render. The fix is `shallowRef`, and it is noted in PROGRESS.
- **Tests:**
  - 8 Rust tests (`tests/inspect.rs`, using a package built in memory).
  - 2 engine tests, through WASM, with a hand-built `.tar.gz`.
  - 6 slash tests.
  - A smoke step that opens the dialog, saves `paper-size: "a4"` and screenshots it.

### PDF export, package cache, template gallery (Milestone 1)

- **PDF export:** the worker transfers the bytes from `engine.pdf()`, and the app downloads them through an object URL. The smoke test catches the download with CDP `Browser.setDownloadBehavior` and checks for `%PDF`; the sample is 34 KB.
- **Package cache:** `cachedPackages` keeps `@preview` archives in the Cache API. With the sample, a reload compiles in ~25 ms with no Universe requests (first load: 500–900 ms).
- **Universe index:** 5,305 package versions, 2,594 with `[template]`, 921 distinct template packages. It sends CORS headers, and thumbnails too (`max-age` 90 days).
- **Starters:** the gallery smoke step picks `basic-resume`, whose starter needs `scienceicons`. Both come through the request loop, and the result compiles.
- **WASM size:** 25.6 MB raw, 6.4 MB brotli. The toml dependency added ~0.2 MB raw.

### Native engine on Tauri desktop (Milestone 1)

- **Same interface, two cores:** `MycelEngine` (the fetch and request loop) is now async over an `EngineCore`. The worker's message handling moved to `engine-host.ts`. In the desktop app it runs on the main thread with `nativeCore()`, whose calls are Tauri commands running in `spawn_blocking` on one `Mutex<Engine>`.

- **Bench, 5,000 blocks, WebKitGTK 2.54, same release app, `?bench=5000` with and without `&engine=wasm`:**

  | | WASM worker | Native |
  |---|---|---|
  | Compile, cold | 809 ms | 576 ms |
  | Compile, warm | 533 ms | 459 ms |
  | Cold round trip (serialize + compile + IPC) | 1,504 ms | 1,317 ms |
  | Keystroke p50 / p95 / max | 7 / 19 / 23 ms | 7 / 18 / 21 ms |

  The gain is smaller than spike (d)'s 2× (process, fonts and PDF) because the timings include rendering hundreds of pages to SVG and shipping them back as JSON.

- **Debug builds:** `cargo tauri dev` without `--release` compiled cold in 7.4 s and warm in 4.2 s.

- **2.4 s stall:** the stall from spike (d) didn't show up in either release run. It did appear once in the debug native run (2,453 ms), so it isn't specific to WASM.

- **Self-test in the desktop app:** puppeteer can't drive WebKitGTK, so `?selftest` runs every engine message through the app's own connection and posts a report to the dev server. In the native release app, all 7 steps pass with the same results as WASM in Chromium: the same jump target and the same 34,343-byte PDF. The sample render with its package and HTTP fetches took 396 ms native vs 748 ms WASM.

### Self-hosted font store (Milestone 1)

- **Detection:** missing fonts are found from Typst's `unknown font family: <name>` warning (`check_font_list` in typst-library). The engine turns each new family into a `Request::Font`, so fonts ride the same request loop as packages and resources.
- **Store:** TeX Gyre from CTAN (8 text families and Chorus, 5 math families). Each index entry was checked by compiling with that family: none were reported missing.
- **Result on the sample:** charged-ieee pulls TeX Gyre Termes and Cursor (8 files) from the store, and the PDF shrinks from 34,343 to 29,344 bytes because it now embeds Termes instead of a fallback. The self-test passes with no missing fonts, both as WASM in Chromium and natively in the desktop app.

### Single-user polish, step 1: local documents

- **Direction change:** before Milestone 2 (server), the single-user and offline experience gets polished in 6 steps (see PROGRESS). Pages are stored as Yjs from day one, so sync won't need a migration.
- **Doc attributes:** `prosemirrorJSONToYDoc` → `yDocToProsemirrorJSON` drops `doc.attrs` entirely (checked), so the template header lives in a `Y.Map` (`attrs`). `DocAttrsSync` writes to it only for real `DocAttrStep`s, and only after its first pull from the map. Otherwise y-tiptap's initial rebuild, where the attrs are still null, would erase a saved template.
- **IndexedDB deletion:** deleting a page first hung. y-indexeddb's `destroy()` closes asynchronously, and `deleteDatabase` waits for open connections. `close()` is now awaited before deleting.
- **Font store bug:** a screenshot showed all body text bold. `texgyretermes-regular.otf` (and 9 other files) were HTML bot-check pages from a CTAN mirror, served with status 200. The earlier family-level check passed because the other Termes faces existed. The script now validates font signatures and retries, and every file was rechecked to add at least one face.
- **Smoke test:**
  - The reload keeps the edits and the template.
  - A template becomes a second page.
  - Switch, rename, and delete with confirmation (Esc keeps the page).
  - Undo and redo work through Yjs (checked separately).

### Outline-style sidebar, nested pages and folders

- **Pattern choice:** the tree is a navigation list with disclosure buttons, not an ARIA `tree` widget. The rows need extra controls ("+" and "⋯"), which a treeitem shouldn't contain, and every control stays reachable with Tab. Menus follow the menu guide: a `popover="auto"` opened by invoker commands, `focusgroup="menu"` with a role and arrow-key fallback, and anchor positioning with a script fallback.
- **Bugs caught by the smoke test and screenshots:**
  - `textarea.select()` doesn't move focus in Chromium; call `focus()` first.
  - Tiptap's `commands.focus()` waits a frame, so keys typed right after Enter in the title still landed in the title ("Meeting notesAgenda"). Now `view.focus()` and `setTextSelection` run synchronously.
  - Headless Chromium reports `hover: none`, so the row actions always show in its screenshots, as intended for touch.
- **Highlight fix:** the open page was highlighted in Starred, Recent and the tree at once (reported with a screenshot). Only the tree row marks it now, across the whole row.
- **Drag and drop:** pointer events with pointer capture, per the drag-and-drop guide, rather than HTML5 DnD.
  - The drop spot comes from the visible rows' rectangles.
  - Nothing reorders mid-drag; a `position: fixed` `::before` line on the list marks the gap.
  - **Bug found by the smoke test:** after a drop, the row re-renders, no click follows `pointerup`, and the "swallow the drag's click" flag ate the next real click (the "⋯" trigger). The flag now lives for one task. An escaped drag keeps tracking its pointer until release, so letting go can't open the page.

### Vue and Tailwind refactor of `apps/web`

- `App.vue` is now a thin coordinator. Engine messages and render sequencing live in `useEngineClient`; page storage, selection and CRUD in `useWorkspace`; templates/catalog/slash functions in `useTemplateState`; and the Tiptap lifecycle plus title/template bookkeeping in `useEditorSession`.
- UI boundaries: `AppHeader` + `ViewToolbar`, `EditorPane`, `PreviewPane` and `SlashMenu` came out of `App.vue`. `Sidebar.vue` provides `PageTreeKey`, and recursive `TreeNode.vue` injects it instead of forwarding seven events through every level.
- Styling moved to Tailwind v4 with `@tailwindcss/vite` and CSS-first `@theme inline` utilities (no `tailwind.config.js`). Global CSS is now tokens, base layout, Tiptap/node-view CSS, preview paper, drag markers, dialog backdrops and forced-colors overrides. The unused `css` dependency was removed.
- Two smoke-test regressions were caught and fixed: the app bar lost the `.status` hook (the test waits for the compile text), and moving the ProseMirror caret override into `@layer components` made it lose to ProseMirror's unlayered `.ProseMirror-hideselection * { caret-color: transparent }`. Overrides that must beat library CSS now stay outside Tailwind's layers.
- Validation: `bun run build` is clean (only the existing WASM chunk-size warning), and the full `bun run smoke` passes every step: compile, fonts, click-to-block, PDF, template options, Typst shortcuts, math, slash menu, function blocks, toolbar keyboard navigation, package cache, local pages, gallery, page list, dragging and page tree.
- The remaining root-level SFCs moved into `src/components/`, grouped as `layout/`, `editor/`, `preview/`, `page-tree/`, `templates/` and `ui/`. `page-tree-context.ts` became `components/page-tree/context.ts` beside its only consumers; only `App.vue` and app bootstrap/engine files remain at `src/` root.
- Screenshot comparison found three Tailwind migration details worth restoring: Tailwind preflight's `line-height: 1.5` shifted all text down ~3 px, the shared `.icon-button` size had been dropped (28 px → intrinsic 16 px), and the sidebar brand used `text-lg` instead of the original `1.05rem`. Those global rules are back; the second full smoke run still passes.

### Continued `App.vue` decomposition and TypeScript 6

- `App.vue` now only composes: `SidebarPanel.vue` owns the nav wrapper/brand/`v-show`, `AppDialogs.vue` owns the gallery/options/delete dialogs and their refs, `useDocumentSession.ts` owns page/editor lifetime (including first run, imports, CRUD and stale-page guards), `usePreviewJump.ts` owns click-to-block scrolling/highlighting with its sequence guard, `useSidebarVisibility.ts` owns `mycel:sidebar` and Ctrl+\\, and `useBenchmark.ts`/`utils/downloadPdf.ts` hold the remaining one-off workflows.
- Benchmark mode must not run the normal `start()` startup: it creates its own in-memory page when the engine reports ready. Forgetting this would race the first-run welcome import.
- `apps/web` is pinned to `typescript@~6.0.3`, while `packages/{editor,engine,store}` stay on `^7.0.2`. `vue-tsc@3.3.14` imports `typescript/lib/tsc`, which TS7's package exports no longer allow; Volar peers also declare `typescript: <7`. A `.github/dependabot.yml` (Bun ecosystem) ignores TypeScript major bumps for `/apps/web` only.
- `bun install` keeps both compiler versions in the lockfile: `apps/web/node_modules/.bin/tsc` is 6.0.3, the packages' is 7.0.2. `bun run typecheck`, `bun run build` (only the existing WASM chunk-size warning) and the full `bun run smoke` all pass after the decomposition; smoke confirms the stable selectors, debounce/stale-result behaviour, first-run import, PDF, dialogs, page tree, dragging and Ctrl+\\.

### Default template that looks like the editor

- A document without a template now compiles with `apps/web/src/default-template.typ` (`mycel-default`), which the preview wrapper (`previewMain` in `engine-host.ts`) puts in front of `#include "/doc.typ"`. Templated documents are unchanged. The PDF export uses the same main file, so it gets the template too.
- One spec, two implementations: the editor's document CSS in `style.css` uses the same numbers, with 1rem in the editor = `base` (11pt) in Typst. Inter (added to the font store from CTAN, SIL OFL, 6 styles) is the face on both sides; code is DejaVu Sans Mono from the default fonts. The measure is 44rem ↔ 44 × 11pt, centred on A4, so in Edit mode lines break where the PDF breaks them.
- Matching CSS line height in Typst: `par(leading: 0pt)` plus `text(top-edge, bottom-edge)` set to the browser's line box, i.e. Inter's ascender/descender (0.96875/0.24121em) plus half the leftover leading on each side (`line-box(1.55)`, headings `line-box(1.3)`). `linebreaks: "simple"` breaks greedily like the browser.
- Typst gives block quotes `above: 2.4em`/`below: 1.8em` in their realization; `show quote.where(block: true): set block(spacing: ..)` overrides it. Raw text is 0.8em by default, so the editor's `code` is 0.8em too.
- Editor lists draw their markers with `::before` (bullet 0.4em in, numbers right-aligned in 1em, bodies at 1.5em) to match Typst's marker placement; the function-argument `<ol>` is excluded.
- Known differences: task items still show a bullet plus the preview checkbox in Typst, but only a checkbox in the editor. Split view is narrower than 44rem, so lines break differently there. Dark mode only affects the editor; the PDF is always light.
- `bun run smoke` passes everything up to the page-tree step, which fails on `.add-child` with or without this change (pre-existing).
- Follow-up: the default template has options. `mycel-default(paper: "a4", text-size: 11pt, body)`; the side margins are computed in `context` from `page.width` so the 44-unit text column stays centred on any paper (never below 1.5cm, so small paper shortens the line instead). The page keeps its values in a new doc attribute `defaultTemplateArgs` (`[{ name, value }]`, in the schema and in `DocAttrsSync`'s keys), and the preview main applies `#show: mycel-default.with(..)`.
- "Template options" is now always in the page menu. Without a template it edits the default template through `useTemplateState.optionsTemplate/optionsSignature`; the signature is hand-written in `apps/web/src/default-template.ts` because the template isn't a package the engine can inspect. Checked in Chromium: A4 → A5 at 9pt changes the preview page to 419.5 × 595.3pt and survives a reload.
- More default-template options: `font`, `heading-font` (auto = body), `code-font`, `line-height`, `justify`, `page-numbers`, `heading-numbering`, `lang`. Line boxes are no longer hard-coded for Inter: `css-lines(height, body)` measures the current font's ascender/descender in `context` (`measure(text(top-edge: "ascender", bottom-edge: "baseline")[x])`) and sets the edges from them. The defaults render as before (2 differing pixels on a full page).
- Gotcha: a top-level `#let measure = 44` in the template shadowed Typst's `measure` function ("expected function, found integer"); renamed to `line-length`.
- The editor follows the text options: `defaultTemplateEditorStyle(args)` turns them into `--doc-font`, `--doc-heading-font`, `--doc-code-font`, `--doc-line-height`, `--doc-align` on the document wrapper, and `document-fonts.ts` adds `FontFace`s from the same files the engine uses (default fonts by a small table, font-store families via `index.json`, weight/style from the file name). Paper size, text size, numbering and language are PDF-only. Checked: Libertinus Serif + justify breaks the test paragraph identically in Edit mode and the preview.
- Options dialog: centred (`m-auto`; Tailwind's preflight zeroes the `<dialog>` margin, so the gallery got it too), one row per option with name + one-line docs on the left and a content-sized value box (`field-sizing: content`, `size` fallback) on the right, the default as placeholder, and `<datalist>` suggestions. `OptionParam` (in `default-template.ts`) extends the engine's `ParamDoc` with `docs`/`suggestions`; Universe templates' params simply don't have them.
- Task lists in the preview: the checkbox rules moved to `apps/web/src/preview-checkboxes.typ` (preview main, every document, not exported). A list whose items all start with `[ ]`/`[x]` drops its bullets. An element's fields are resolved before show rules run, so `set list(marker: ..)` inside `show list` only reached *nested* lists; the rule rebuilds the list with `marker: []`, `body-indent: 0pt` instead (and skips lists whose marker is already `[]`, which stops the recursion).
- Checked boxes sat lower than unchecked ones: a `box` with content takes its baseline from that content (the ✓), an empty one from its bottom edge. The tick is now `place`d, so both share the baseline. The editor's task list moved to 0.4em in with a 0.5em gap, where the default template's preview puts them.
- Two sample pages on first run: "Welcome to Mycel" (`apps/web/src/sample.typ`, no template, so the default template; it is left open) and the IEEE paper (`sample-ieee.typ`, the old sample). `useDocumentSession.importInto` imports one page at a time, because the `imported` reply has a single target. The desktop self-test keeps using the IEEE sample (it checks template functions and font-store fonts). The smoke test checks the welcome page (default template, Inter from the store, its options: A5 → 419.5pt wide), deletes it, and runs the rest on the IEEE page as before.
- Bug found by that: `DocAttrsSync` dropped attribute changes when another plugin appended a transaction (trailing node, Yjs): its "changed locally" plugin state only looked at the last transaction, so the import's `template` was never stored and vanished on the next open. Appended transactions now keep the flag (`tr.getMeta("appendedTransaction")`); covered by `doc-attrs.test.ts` with a fake view (no DOM in those tests). The old single-sample flow happened not to trigger it.
- The checkbox show rules now apply only inside lists, so `[ ]` in inline code (the welcome page's typing tips) stays text.
- Gotcha: `git stash` / `git stash pop` on a file the Vite dev server serves left it serving the stale module; restart `bun run dev` after that.

### Smoke fix and offline (polish step 2)

- Smoke test: the page-tree step clicked the hover "+" (`.add-child`), which the Tailwind decomposition (4240eaf) commented out in `TreeNode.vue`. The test now uses the row's "⋯" → "New page inside"; the button stays hidden. Full smoke passes again.
- Service worker, written by hand (~90 lines, `apps/web/src/sw.ts`) instead of Workbox/`vite-plugin-pwa`. The plugin emits it with `this.emitFile({ type: "chunk" })` and rewrites the chunk in `generateBundle`.
- Gotcha: string placeholders don't survive minification. `"__MYCEL_VERSION__"` was folded into the `` `mycel-shell-${VERSION}` `` template. They are now `declare const` free identifiers, which a minifier can't rename or fold, replaced by regex after bundling.
- Gotcha: `vite preview` (and many servers) send `Vary: Origin`. Module scripts are CORS requests with an `Origin` header, the install-time `Request`s aren't, so `cache.match` missed every JS/CSS file offline. Fixed with `ignoreVary: true`.
- Gotcha (testing): puppeteer's `page.setOfflineMode` doesn't reach the engine's dedicated Web Worker (`Network.emulateNetworkConditions` is "Not supported" on worker targets), so the worker still fetched Universe. Request interception does cover it; the test aborts `*.typst.org` with `internetdisconnected`. Stopping the preview server makes same-origin requests fail for real.
- Bug found by the offline test: "New from template" created the page before loading the starter, so offline it left an empty page and the next compile overwrote the error. The page is now created in `applyImport`, and an engine `error` cancels the pending template.
- Engine errors no longer read "Error: Error: …" (`engine-host.ts` posts `error.message`).
- Checked against `modern-web-guidance` (`performance` → Service Workers & Caching, `accessibility` → Live Regions) afterwards. The cache strategies already matched. Changed: the catalog is now stale-while-revalidate ("for dynamic, non-critical resources"), the badge lost its `title` tooltip (not reachable by keyboard or touch), and its separate `role="status"` became part of one app-wide polite announcer ("centralize live regions"). The old status line announced every "Compiled in N ms" and "Loading…" ("don't use live regions for interstitial states"), so it isn't a live region any more.
- `bun run offline` passes twice in a row; `bun run smoke` (now checking that moves are announced and no second live region is back), `bun run typecheck` and the engine tests pass.
- Note: if the agent session moves (e.g. to the desktop app), a dev server started from the old shell is gone; restart `bun run dev`.

### Files and images (polish step 3), 2026-11-30

- Design: bytes once per content (SHA-256 keys in `mycel-assets`), paths per page in the page's Yjs doc (`files` map). Image `src` stays a plain relative Typst path (`assets/x.png`), so the exported `.typ` plus its files compile with the plain `typst` CLI; the editor maps paths to object URLs through `MycelImage`'s `resolve`.
- The engine host handles messages concurrently, so a render sent right after `files` could compile first. `files` chains onto a promise *before* any `await`, and renders await it. Adding files in the UI also waits for that sync, so a pasted image's first compile already has the file (no "file not found" flash).
- Template starters' files used to be set in the engine only (`starterFiles`) and were gone after a reload; they now go to the page's `files` like everything else.
- File choosers use a detached `<input type="file">` (`webkitdirectory` for folders) rather than the Chromium-only File System Access pickers; they must open within the click/Enter.
- Paste prefers the clipboard's image *file* over its HTML: a copied picture's HTML points at a web URL Typst can't load.
- Testing: synthetic `ClipboardEvent("paste", { clipboardData })` and `DragEvent("drop", { dataTransfer })` reach ProseMirror's handlers in Chromium; puppeteer's file chooser accepts a directory path for a `webkitdirectory` input. The three 1×1 test PNGs differ in colour so they are distinct assets.
- Checked: `bun run test`, typecheck, clippy, full `bun run smoke` (new steps: open folder, paste, drop, slash Image, zip export, reload), `bun run offline`, and the self-test in Chromium (WASM) including the new "image file" step. Not checked: the native self-test and WebKitGTK drop/download.
- Follow-up the same day: "Open .typ file…" / "Open folder…" became one **"Import…"** menu, since Mycel copies files into the workspace rather than editing them on disk ("Open" stays for the desktop app's step 6). Options weighed: an import menu, `.zip` import (mirrors the export, and is how Typst projects are usually shared), drag-and-drop on the sidebar, pasting Typst source, and a native Open. Chosen: menu + zip + drop.
- `ActionMenu` gained a `trigger` slot and `triggerClass`, so the Import trigger looks like the sidebar buttons.
- Dropped folders are walked with `webkitGetAsEntry()`; the entries must be taken during the `drop` event (the item list is emptied after it). Synthetic `DataTransfer` items in tests return no entry, so `getAsFile()` is the fallback.
- A macOS zip has a `__MACOSX/` folder next to the project's; it counted as a second top folder (so the page was named after the zip), so skipped folders are now filtered while unpacking.
- Vue sets the sidebar's `data-file-drop` on its next render: the smoke test waits for the highlight before dispatching the drop.

### Editing polish (polish step 4), 2026-11-30

- Scope: formatting bubble, link editing, diagnostics on blocks, shortcut help, plus pasting Typst source as blocks (moved here from step 3).
- Bubble written by hand (fixed position from `coordsAtPos`, refreshed on every transaction and on scroll/resize) rather than `@tiptap/extension-bubble-menu` + Floating UI: the slash menu already works this way, and the bubble needs three modes (format, link at caret, link editor) driven by Vue state anyway.
- Visibility is "editor focused or bubble focused": the editor's `blur` fires before the bubble's `focusin`, but both land before Vue flushes, so the link field isn't unmounted in between.
- Gotcha: Tiptap's `focus()` command waits a frame. Leaving the bubble with Escape and typing right away sent the keys to the bubble (End moved to its last button). `ed.view.focus()` is synchronous and restores the selection.
- Gotcha: the link field was `type="url"`, whose validation blocks submitting `typst.app`; it is `type="text"` with `inputmode="url"`, and `normalizeHref` adds the scheme.
- `useRovingToolbar` replaces the inline roving-tabindex code in `ViewToolbar.vue`; it follows a conditionally rendered element with a `watch` (the bubble's toolbars come and go).
- Block diagnostics: diagnostic ranges and block spans are both UTF-8 byte offsets into the same serialized source, so locating is a `blockAt` on the range start. The message is a widget decoration *after* the block (inside it would sit in the editable text), with a key built from the messages so ProseMirror reuses the DOM between identical compiles. Diagnostics from compiles that are still fetching packages are not shown, so a template's "package not found yet" can't flash on a block.
- Typst paste: ProseMirror only tells `clipboardTextParser` about Shift, so the plugin tracks Shift from keydown/keyup. Reconfiguring the view's plugins to track the paste point would recreate every plugin view (including Yjs sync), so the point is a marker mapped in the plugin's own `state.apply`. The blocks go in as `Slice.maxOpen`, so one pasted paragraph merges into the current line and a heading pasted into an empty line stays a heading.
- Checked: `bun run test` (editor 80 incl. the new `editing.test.ts`, engine 22, store), web typecheck and unit tests, and the full `bun run smoke` with the new steps (screenshots `format-bubble.png`, `block-diagnostic.png`, `shortcuts.png`). Not checked: WebKitGTK and the native self-test (no new engine commands besides `parse`, which goes through the shared `engine-host.ts`).

### Preview polish (polish step 5), 2026-11-30

- Scope: zoom, editor → preview jump, re-rendering only changed pages.
- Changed pages: options weighed were an engine-side SVG cache (saves rendering, still sends every SVG over IPC/JSON), host-only diffing (saves the DOM, not the rendering) and keys end to end. Chosen: keys end to end, with each layer (engine → `MycelEngine`, host → UI) leaving out what the next one already has. `Engine::compile` keeps its full output unless `set_reuse_pages(true)`, so Rust tests, examples and the template gate are unchanged.
- Gotcha: the UI drops superseded `rendered` messages (`seq` check), but the host has already counted their pages as sent. The UI's key → SVG cache is therefore updated from every ok message before the `seq` check.
- Gotcha: `typst_ide::jump_from_cursor` returns nothing unless the cursor is in a `Text`/`MathText` leaf, so headings' `=`, list markers and function names find nothing; the engine walks neighbouring leaves.
- Gotcha: `MycelWorld` edits sources in place (`Source::replace`), so span numbering can't be rebuilt by reparsing old text. The engine keeps the `Source` values (cheap `Arc` clones) from the last successful compile instead.
- Gotcha: a ProseMirror `NodeSelection`'s `$head` is *after* the node; `caretLocation` uses `$from` for it.
- `focusgroup` needs a behaviour token (`toolbar`), not `horizontal`; Chromium logs an error otherwise (the smoke test fails on console errors).
- Checked: clippy, `cargo test --workspace`, `bun run test`, web typecheck, full `bun run smoke` (new steps: Ctrl+Alt+P marker, zoom in and Ctrl+0), and the self-test in Chromium (WASM): "jump from cursor" (block 1 → page 1) and "unchanged pages are not resent" (1 page reused). Not checked: the native self-test and WebKitGTK. No timing yet for long documents; the 5,000-block benchmark is the place to measure it.


### Page files view and asset cleanup (polish step 5b), 2026-11-30

- Asked for: deleting an image block left its file in the page's `files` map (still sent to the engine and put in exports), and asset bytes were never deleted, not even with their page.
- "Used" means "read by the last successful compile". Options weighed: scanning blocks for image nodes (misses `#image` in raw Typst, a template's `#bibliography`, `#include`d chapters), searching the serialized source for the path string (misses computed paths) and asking the engine. Chosen: the engine. `MycelWorld` records project files `source()`/`file()` serve; `CompileOutput.files_read` returns them.
- Checked first: comemo validates a cached result by calling the tracked `World` methods again, so a compile reports every file it depends on, not only the files whose results weren't cached (Rust test `compile_should_report_files_read_by_cached_results_after_an_edit`).
- Files are never deleted automatically when a block goes: undo would bring back an image without its file. Deletion happens in the Files dialog, with a confirmation that says when the document still uses the file.
- Reference tracking: the index document keeps `assetRefs` (page id → asset keys). `Workspace.openPage` writes the page's entry and keeps it current while the page is open, and `remove` drops it. `collectAssets` loads any page without an entry once (pages saved before this change), so their bytes are never deleted by mistake. Keys stored but not yet put in a page's map (`usePageFiles`' `storing` set) are kept. Collections run one at a time.
- Collection runs after files are removed in the dialog and after a page or folder is deleted.
- Checked: clippy, `cargo test -p mycel-world`, `bun run test` (store +4 collection tests, engine +1 `filesRead`), web typecheck, full `bun run smoke` (new step: pic.png "Used" → delete the image block → "Not used" → "Remove unused" → no files; screenshot `web-files.png`). Not checked: the native self-test (no new Tauri command; `files_read` travels in `CompileOutput`) and WebKitGTK.

### Desktop finish (polish step 6), 2026-11-30

- Scope: native save dialogs, menus, window title, `.typ` file association and SQLite storage.
- SQLite uses **own `rusqlite` commands**, not `tauri-plugin-sql`. Reasons: Yjs updates and assets cross IPC as raw bytes (not JSON arrays), the webview gets per-operation security instead of SQL for a whole database, the schema and migrations stay in Rust, `cargo test` can exercise the store, and the same bundled `rusqlite` works on mobile. The UI adapters (`native-store.ts`) are `DocStorage`/`AssetStore` implementations, so the workspace code still doesn't know which store it has.
- A document is kept as its Yjs update log, not a blob per save: an append is one small row and a crash keeps every committed update. Loading more than 64 updates compacts them into one snapshot. `compact_doc` inserts the snapshot with the sequence number it was loaded through; if writes arrived meanwhile they have higher numbers and stay after it.
- Updates are merged while a write is in flight (`Y.mergeUpdates`), so typing never queues one IPC call per keystroke. A failed write goes back to the front of the queue and is retried with the next change.
- Opening a `.typ` takes the files its string literals refer to (following included `.typ` files), not the whole folder. That's the difference between opening `~/Downloads/x.typ` and importing all of Downloads. Paths resolve as Typst resolves them and must stay inside the file's folder; symlinks that lead out are ignored.
- Links store the file's bytes as last read or written, so Save can tell an external change from an unchanged file without trusting mtimes. "Save As" stores no bytes: the native dialog already confirmed replacing the target, so the first save writes it unconditionally.
- A second launch (double-clicking a `.typ`) hands its arguments to the running app through `tauri-plugin-single-instance`; macOS delivers files as `RunEvent::Opened` instead. Both go through `FilesState::open_from_outside`, which queues them and emits `files-opened`; the UI calls `file_take_opened` when it is ready, so files opened before the webview loads aren't lost.
- The menu only carries app-level accelerators. A menu accelerator wins over the webview, so `Ctrl+N/O/S/Shift+S` are safe but undo, formatting and `Ctrl+\` stay editor-handled. macOS needs the standard clipboard items in the Edit menu or its copy/paste keys never reach the webview.
- The window-close guard covers closing the window. The File menu's Quit (and macOS ⌘Q) exit the app without asking; the page is still in SQLite, so only the unsaved-to-disk part is lost, but that's a known gap.
- Checked: `cargo test --workspace -j 6` (Rust 22 in the app, including store, file and IPC tests), clippy, web typecheck, production build, `bun run smoke` (web unchanged, IndexedDB path), web unit tests including `decodeUpdates`. Not checked: the native self-test, the desktop app itself (menus, dialogs, file association) and WebKitGTK.

### Desktop live-plugin `TypeError: Load failed`, 2026-11-30

- Symptom: the desktop app's live plugin (`@mycel/sdk` `when-ready`) showed `TypeError: Load failed` in its error box, while the same document worked in the browser.
- Measured in a fresh desktop run (temporary overlay in `main.ts`, logging in the fetcher) instead of guessing: page origin `http://localhost:5174`, `navigator.onLine` true, `GET https://api.github.com/repos/typst/typst` → 200, `/fonts/fonts.json` → 200, and the repo card rendered. Only `https://typst.app/` failed, which is expected CORS and unrelated (the demo plugin requests the GitHub API).
- So the failure is transient (typically the network not being up yet at launch) and can't be reproduced once the window has loaded.
- It was *sticky*, though: the native engine is long-lived Rust state, so a failed fetch stayed in `MycelWorld`'s resource cache and the red box survived even a webview reload until the app restarted. Two fixes:
  - `directFetcher` retries transient `fetch` failures for idempotent methods (GET/HEAD, 250/750/1500 ms) and wraps the error with the URL. `package` downloads use the same helper.
  - `MycelWorld::set_main` calls `clear_failed_resources`, so a new document (a reload or a page switch) asks for failed resources again. Successful responses stay cached, and a test asserts both halves (`failed_resources_are_retried_after_setting_the_document`).
- Diagnostic overlay and fetcher logging were removed after the measurement; typecheck, `cargo test`, clippy and `bun run test` are clean.

### Desktop check after step 6, 2026-12-01

- Native self-test (`cargo tauri dev --release`, `?selftest`, WebKitGTK, backend `native`): all 10 steps pass, including the step 5/5b/6 additions (jump from cursor, unchanged pages not resent, image file).
- Manual pass by the user (menus, native dialogs, Open/Save/Save As, close guard, IndexedDB → SQLite copy): working.
- Not covered: the `.typ` file association from a file manager, macOS and Windows builds.

### `#` menu and typed Typst calls (polish step 7), 2026-12-01

- Asked for: typing `#image(...)` or `#line()` did nothing (it stayed text and exported as `\#image`), and `#` should open the block menu since that's Typst's own code marker.
- When to convert, options weighed: on the closing `)`/`]` (fires before a `[body]` is typed: `#text(red)[hi]` would convert at `)`), on Enter/leaving the paragraph, or only through a `#` menu. Chosen: leaving the paragraph, plus the `#` menu; `/` kept as an alias for Notion habits.
- No new importer code: the engine's `parse` (from the Typst paste work) already maps `#line()` → function block, `#image("a.png")` → image, `#align(center)[hi]` → function block with body, `#line(length: 50%) after` → paragraph with `rawInline`.
- "Leaving" is tracked in plugin state as the position before the caret's paragraph, mapped through each transaction; when it differs from the new one the old paragraph is checked once in the plugin view's `update`. Enter, arrows and clicks all go through the same path.
- A result that the schema can't take there (a function block as a list item's first child) is skipped with `canReplace`, so no exception and the text stays.
- Undo: with Collaboration the undo stack is Yjs's `UndoManager`, which merges changes within 500 ms; `yUndoPluginKey.getState(state).undoManager.stopCapturing()` before and after the conversion makes it its own step.
- Checked: editor tests (93, +11), editor and web typecheck, full `bun run smoke` with the new step.
- Decided for the next steps: in-editor rendering crops the main compile (per-block compiles lose document context); split screen means two pages side by side, each with its own editor.

### Code blocks rendered in the editor (polish step 8), 2026-12-01

- Asked for: render the live plugin in the editor. Decided after weighing per-block compiles (fast and simple, but template show rules, `set` rules, counters and references come out differently) against cropping the main compile (identical to the PDF; one compile behind, page scale and page breaks to handle). Chosen: the crop.
- Regions come from spans, not introspection tags: tags only exist for locatable elements, while every text run, shape and image carries a span. An item counts for a block when its whole span range lies inside the block's range; a text run's glyph spans are resolved with `Source::find` and merged.
- Horizontal extent is the page's whole drawn area rather than the block's own items, so a template's box or rule around a body isn't clipped and every crop has the column's width (crops then scale consistently).
- Crops are `<img>`s of the page SVG (object URL) inside a frame with `aspect-ratio`, sized and offset with percentages of the frame's width, so they follow the editor column without measuring anything.
- Regions are a separate `regions` message, because `compileSettled`'s `onPass` callback is synchronous and the engine call is async; it carries the pass's page keys to find the SVGs. Stale messages (older `seq`) are ignored.
- Gotcha: shape bounding boxes include the stroke, so a `rect(height: 20pt)` region is 21pt high.
- The smoke test read function-call text from the header button, which now holds the render once regions arrive; it reads the button's `title` (the call) first.
- Checked: clippy, `cargo test --workspace`, `bun run test` (editor 93, engine 33, store, web), web typecheck, full `bun run smoke` with the new step. Not checked: the native self-test with `engine_regions`, WebKitGTK.
- Follow-up (asked for): white paper strips looked odd in the dark editor. Renders now blend with the theme: `mix-blend-mode: multiply` in light mode drops the paper white; in dark mode `filter: invert(1) hue-rotate(180deg)` turns paper black and ink light (hues kept) and `screen` drops the black. Trade-off: photos and filled shapes in a rendered block look inverted in dark mode.

### Custom templates and fonts (polish step 8b), 2026-12-01

- Asked for: uploading custom templates, to write a thesis with the Laurea template. That template is a real package (`typst.toml` with `[template]`, starter in `template/`, logos, CSL and `.bib` inside) and asks for Aptos and Trebuchet MS, so fonts were needed too.
- Options weighed: templates as page files (import the folder, recognize a local `template.typ` header) vs a library of `@local` packages. The user chose both; the local-header part is small (importer + inspector), the library carries the thesis case.
- Library packages are stored as one `.tar.gz` asset each, the format `MycelWorld::add_package_archive` already reads, so the engine needed no new API and sync later moves one blob per package. `typst.toml` is read with a minimal parser for the few keys the UI needs; the engine validates the real manifest when it loads the package.
- Ordering: messages to the host are handled concurrently, so a render could run before the library arrived and fetch `@local/…` from the network. The UI sends the library from `DocumentSession.init` (before the first page opens), and the host chains it like `files`; renders, `newFromTemplate` and `functions` await it.
- Found in the user's template repo: the starter imports `@local/laurea-templates:0.2.0` while `typst.toml` is 0.2.1, so starting a page from the uploaded package would fail; `pinLocalImports` rewrites the starter's own-package import to the stored spec.
- Checked: the Laurea package packed by `tarGz` and loaded into the WASM engine compiles its starter to 14 pages with no diagnostics and lists `thesis`, `appendix`, `long-report`. Clippy, `cargo test --workspace`, `bun run test`, web unit tests and typecheck, full smoke with the new steps.
- Gotcha: clippy's `case_sensitive_file_extension_comparisons` flags `ends_with(".typ")`; use `Path::extension` with `eq_ignore_ascii_case`.
- Follow-up (asked for, after trying it): the Laurea starter's header wasn't recognized because it starts with comments, so Template options showed Mycel's default template; leading comments are now skipped by `detect_template` and kept as the first blocks. Comment-only raw blocks now read as tinted notes and import-only ones as a "Uses … from …" line (`rawDisplay`). Checked in the browser with the real repo zipped (without `.git`): header recognized, options form lists the thesis parameters, chapter banners show as notes, no console errors.

### Front matter, references (polish steps 8d, 8e), 2026-12-01

- Asked for after trying the thesis: the template's TOC and abstract weren't in the editor, references showed bare keys, and backlinks. Decided: editable fields + a live Contents list (not the rendered front pages), then references, then backlinks (within the document and between pages).
- Front matter fields are the arguments the header sets (the starter's choice of what matters), not every parameter; the rest stay in Template options. Content arguments use a separate Tiptap editor with the document schema, round-tripping through the engine's `parse`/`serialize`, so the abstract keeps bold, math and paragraphs.
- Gotcha: the field editors reuse the `.editor` class for styling, which made the smoke test's `.editor .tiptap` selectors hit the title field on templated pages. The document's editor got an extra `doc-editor` class and the tests target that.
- References stay `@key` raw inline nodes (portable Typst); what they point at is a decoration, like block renders, so nothing in the document model changed. Labels are re-scanned on every document change (fine at thesis size; revisit for 5,000-block documents).
- Importer change: `#figure(..) <label>` on one line used to become a paragraph with inline Typst, so labelled figures and tables never rendered in the editor; a call followed only by a label on its line is now a block with the `label` attribute (the serializer already wrote block labels).
- Checked: with the real Laurea thesis, 15 references resolve (e.g. "Westerman et al., 2014", the barriers table by its caption); editor tests 110, doc-model tests, smoke steps for front matter and references (citation text, `@` menu for a source and a label). The user then reworked `FrontMatter.vue` (Contents as its own section); kept as they wrote it.
- Follow-up (asked for): "why author–year instead of the CSL?" The chip text was a guess from the `.bib`; Typst already formats citations with the CSL in every compile, so the engine now returns the text a source range produced (`Engine::texts`). Asked next: headings should look like the template's too, so the same call returns the style of the main run and the editor applies it (font, relative size, weight, number).
- First results were wrong in instructive ways: headings came back doubled ("IntroductionIntroduction") because the template's `outline()` reprints them with the heading's own spans; joining runs by glyph bounds split "1.1" from "Background" (digits are shorter than ascenders) and added gaps ("2021 )"); a hyphenated word read "Commis ­ sion". Fixes: anchor at the element's introspected position, compare baselines and advance widths (gap > 0.15 em is a space), drop soft hyphens.
- The Laurea template prints heading numbers from its own code (`counter(heading).display()`), so their spans point into the package; for a heading, runs immediately before it on its line belong to it. Its headings are 11 pt regular, same as the body, and the editor now shows that, in the PDF's font (Libertinus Serif until Aptos is uploaded).
- `@tab-barriers` prints "Table 1" from the figure's supplement and counter, none of it spanned to the reference; the reference's link rectangle is the reliable boundary.
- Checked: Rust `tests/regions.rs` (13, incl. TOC copy, show-rule numbers, hyphenation, `Table 1`, APA citation), editor 113, engine 33, store 30, web 25, full smoke (expects `[1]`, `Section 1`, `1.` numbers), and the Laurea thesis in the browser.

### Backlinks and page links (polish step 8f), 2026-12-01

- Page links reuse the link mark (`mycel://page/<id>`) rather than a new node: the importer and serializer already round-trip `#link("..")[..]`, the text stays editable, and plain `typst` compiles it (checked `typst-library` 0.15.1: `Url::new` only rejects empty or >8000-byte strings). Considered `[[Title]]` text (not Typst) and a dedicated node (model + serializer + importer work, and an export that needs a rule).
- The links index lives in the workspace index doc, next to `assetRefs`, and is fed from the Yjs fragment rather than the editor, so it stays right whatever changes the page (imports, future sync). Scanning is debounced (400 ms) since a 5,000-block page shouldn't be walked per keystroke.
- Gotchas: Tiptap's Link `isAllowedUri` blanks hrefs with unknown schemes in `renderHTML` (the mark keeps its attrs, the DOM loses them); `protocols: ["mycel"]` fixes it. Inline decorations wrap the text *inside* the link's `<a>`, so a class on them can't style the `<a>`; CSS selects by `href` and `:has(.page-link-missing)`.
- Found by the new smoke step's screenshot: after a page switch the old page's block render crops were applied to the new page by path (`[1] D. E. Knuth…` on the resume page). `switchTo` clears block renders, heading looks and printed references.
- Backlink widgets are `<details>` with `stopEvent`, keyed by their uses, so they keep their open state across edits that don't change them.
- `@` and `[[` share `triggerMenuPlugin`; `SlashMenu.vue` names the list from the item id prefix (`ref:`, `page:`).
- Checked: store 35, editor 121, engine 33, web 25, web typecheck, full `bun run smoke` with the new step (screenshots `web-backlinks-document.png`, `web-backlinks.png`). Not checked: the native self-test (no new Tauri commands) and WebKitGTK.

### Editor zoom, 2026-12-01

- Asked for: a bigger text size in the editor. The editor pane got a zoom bar like the preview's (−, level, +); Ctrl/⌘ +/−/0 with focus in the editor and Ctrl + wheel over it; 50–300%, remembered per viewer (`mycel.editorZoom`).
- It's CSS `zoom` on the document column (`EditorPane.vue`), not a font-size scale: the editor CSS mixes `rem` and `em`, and the front matter uses Tailwind `rem` utilities, so only `zoom` scales everything (renders, fields, backlinks) together. It also scales the 46rem column, so while the pane has room lines break where the preview's do; a narrower pane (split view) rewraps.
- Shared parts moved to `composables/useZoom.ts` (levels, storage, wheel/key input, scroll anchoring); `PreviewZoomBar.vue` became `ui/ZoomBar.vue` with a `label` prop and the controls' `resetHint`.
- Checked: web typecheck, full smoke with a new step (line box 21 → 27 px at 125%, a click lands the caret on the clicked word under zoom, Ctrl+0 resets). Not checked: WebKitGTK (Tauri desktop), where caret placement under CSS `zoom` should be tried by hand.

### Two pages side by side, 2026-12-01

- Asked for: a VS Code-style split view for comparing pages and editing one with its preview next to another. The unit is a pane (`components/pane/PageView.vue`): editor, preview, view mode, compile state, page files and engine. The rest stayed app-level, because duplicating the sidebar or library per pane would be wasted work.
- Chose a ref-counted page cache (`useOpenPages`) over one `Y.Doc` per pane: the same page in both panes is then literally one document, so live sync needs no code, and per-pane copies would have to merge somewhere anyway (and fight the Collaboration extension).
- Chose a real second engine rather than routing both panes through one: compile state, requests and page files are per page, and a template-heavy page shouldn't block the other pane's keystrokes. Cost: a second Web Worker in the browser, and a map of engines on desktop (all `engine_*` commands gained an `engine: u32` first argument; `engine_close` frees it). The second engine only starts when the second pane opens.
- `App.vue` reversed from "the app" to "the shell": focused-pane proxies (`page`, `editor`, `pane`, `status`) plus `useDesktop`, menus and dialogs act on the focused pane. Splitting the composables first (catalog, workspace actions) kept `PageView.vue` around 400 lines instead of one 2,000-line component.
- Gotchas: a `computed` for the focused page must read `workspace.pageList` and find by id; `workspace.get(id)` didn't re-evaluate when the page's title changed with its content. Two editors need distinct listbox ids (SlashMenu `listboxId`). Any code still reading the old global `engine.status`/`pages`/`source` silently shows the wrong pane.
- Shortcut reshuffle, as asked: sidebar toggle is Ctrl/⌘+Alt+B (Bold keeps Mod-b), Ctrl/⌘+\ is the split and again focuses the other pane. The smoke test's old sidebar step moved with it.
- Layout persistence is `localStorage` (`mycel:layout`: panes with page + mode, focused index, ratio), restored before the first page opens so there is no flash of a one-pane layout.
- Checked: typecheck, build, `bun run test` (editor 121, engine 33, store 35, web 25), full smoke with new steps (split via Ctrl+\, refocus, live edits across both panes, divider keys and remembered ratio, close, open-to-side from a row menu, reload restores both panes and ratio, narrow viewport shows one pane and its title switches focus back), clippy `--workspace --all-targets`. One smoke run hit Puppeteer's "Node is detached from document" when a compile and a synced edit rerendered the node under the click; the split steps now retry detached clicks (and the paragraph click uses `:last-of-type` instead of a held handle), and the rerun passed. Rustfmt was left alone: the pinned toolchain already disagrees with HEAD in ~15 crates, so `cargo fmt --all` would have buried the change in unrelated churn. Not checked: WebKitGTK by hand and the native self-test with two engines.

### Contents panel, 2026-12-02

- Asked for: an Outline-style table of contents beside the document on every page with headings, not only templated ones. The list moved out of `FrontMatter.vue` into `components/editor/ContentsPanel.vue`, rendered by `EditorPane.vue` as a sticky column left of the document (`PageView.vue` still builds the numbered outline and passes `@jump="preview.reveal"`, so a click selects the heading, focuses the editor, scrolls and highlights it).
- Space: the pane is a size container (`[container-type:size]`, it already had `contain: strict`) and the column is `hidden @min-[56rem]:flex`, so two panes side by side or a narrow window simply drop it with no horizontal scroll; under two headings it isn't rendered. The panel sits outside the zoomed document column, so editor zoom doesn't scale it. The hide/show button (`mycel:contents` in localStorage, `useContentsPreference`) stays when collapsed, so the column can come back.
- Scroll-spy (`useHeadingSpy`): the current heading is the last one that reached the middle of the scroll area (where a click scrolls its heading, `block: "center"`), the first at scrollTop 0, the last visible one at the very bottom. Chose the middle line over the top edge because a clicked heading is centered and would otherwise never be the marked one. A clicked entry is pinned as current until the reader wheels, touches, types or drags the scrollbar.
- Checked: typecheck, `bun test` (web 29), smoke steps (welcome page panel, click puts the caret in the heading, `aria-current` follows wheel scrolling, zoom doesn't scale the panel, toggle remembered, IEEE page keeps Typst's numbers "I.", "A.", "B.", a one-heading page has no panel).

### Compile performance review, 2026-12-02

- Asked for: a review of compile performance (flicker while typing raised the question of incremental compilation). Measured first: `cargo run -p mycel-world --release -j 6 --example profile -- 5000 7` compiles a 5,000-block page (310 pages) the way the app does (default template, checkbox rules, `set_reuse_pages(true)`), then times one-word edits and prints Typst's own phases from `typst-timing` (trace in `target/profile-trace.json`).
- Typst is already incremental: cold compile ≈ 510 ms, a warm one-word edit 2.6 ms including SVG of the 3 changed pages (185 ms with all 310 pages exported). Typst's phases are under 1 ms (comemo). Splitting `/doc.typ` into chunks would buy nothing.
- The real cost was ours: `regions`/`texts` (run after every compile) resolved each glyph's span with `Source::find`, a walk from the root per glyph: ≈ 10.5 s each at 5,000 blocks. `SpanIndex` walks the tree once into a `HashMap<Span, Range>`: regions 10,458 → 17 ms, texts 10,467 → 24 ms. This likely explains the multi-second keystroke stalls seen on desktop (the native engine's mutex was held through them); not re-measured there.
- Browser bench (`bun e2e/bench.ts 5000`, Chromium headless): warm compile 533 → 141 ms. Typing p50 was 40 ms (old run, before many features: 7). A Chromium trace showed a full layout of 1,045,462 objects per keystroke (24 ms) plus ≈ 5 ms layerize: the preview's inline SVG pages, one `<use>` per glyph (338k). `contain: strict` on the pane doesn't stop it; `content-visibility: auto` on pages only got to 26 ms. Fix: `useNearViewport` mounts a page's SVG only within one viewport; the rest are boxes with the page's aspect ratio. Typing p50 40 → 23 ms, p95 47 → 24.
- What's left: with the preview hidden p50 is 15 ms. ≈ 8 ms is layerize of the mounted pages' glyphs (`will-change` on pages didn't help; `<img>` pages would, at the cost of text selection in the preview). Editor side per keystroke: ProseMirror's view update over 5,000 top-level nodes ≈ 1.6 ms, y-prosemirror ≈ 1.1 ms, our plugins ≈ 1.7 ms (heading spy 0.7, references decorations 0.5, contents/outline 0.3), layout ≈ 4 ms.
- Gotcha: an `IntersectionObserver` reports every target as out of view while its root is `display: none` (editor-only mode), so the pages blanked for a frame when the preview came back; the smoke test's click-to-block step caught it. Reports are ignored while the root has no height.
- Checked: clippy `--workspace --all-targets`, `cargo test --workspace` (149), web typecheck, full `bun run smoke`, bench numbers above. Not checked: the desktop app (WebKitGTK) and the native self-test.

### HTML export, 2026-12-02

- Asked for: try Typst → HTML. Typst 0.15.1 already ships `typst-html` (a dependency of `typst`), behind the in-development `Feature::Html`. The world's library now enables it; that only adds the `html` module, and a test confirms paged compile + PDF still work with `html.elem` in the source.
- `Engine::html()` is a separate `typst::compile::<HtmlDocument>` of the current sources, then `typst_html::html`. Requests it raises are dropped (the paged compile already fetched everything). Errors and warnings come back as the usual `Diagnostic`s.
- Results: Mycel's default template gives clean semantic HTML (`<h2>` for `=`, lists, tables, MathML). The IEEE sample loses heading tags: its `show heading` rule builds styled text, so Typst emits `<span style="display: block; font-variant-caps: small-caps">`. Page setup, `place`, `v`, `h` are ignored with warnings; the app names them in the status line after export. A plugin card (boxes) becomes an inline-block span without its styling; wrapping such blocks in `html.frame` (inline SVG) is the likely next step.
- The exported file gets a small reading stylesheet (`utils/htmlExport.ts`, light/dark via `color-scheme`); Typst's own `<style>` stays first.
- Checked: clippy `--workspace --all-targets`, `cargo test --workspace` (154, 5 new in `tests/html.rs`), `bun run test`, web typecheck, full smoke with a new step (menu order, download has a doctype, our stylesheet and MathML). Not checked: the desktop app's File menu item and save dialog by hand.

### Mobile layout, 2026-12-02

- Asked for: fix the mobile view; then "layouts/mobile.vue and desktop.vue". Screenshots at 390×844 (touch, mobile UA) showed: the sidebar stacked above the page taking half the screen, split mode giving the editor ~50 px, hiding the sidebar collapsing editor and preview to nothing, the header wrapping to two rows with the title cut to "W…", the zoom bar over the text, 28 px buttons, and on the IEEE page the whole app wider than the screen.
- Two layouts in `src/layouts/`, fed by App.vue through slots (`header`, `notices`, `sidebar`, default = the panes) via `<component :is>`. App.vue keeps all state and commands; MobileLayout owns only its drawer state. Chosen once per load by device, not width: switching layouts remounts the panes (editor, engine worker), so a desktop window resized below 50rem keeps the desktop layout's narrow arrangement.
- Root causes worth remembering: the narrow shell grid had rows `auto minmax(0,1fr)`, so with the sidebar `display:none` the page landed in the `auto` row; `#app`'s implicit column was content-sized, so a wide editor or field widened the bar too (now `grid-template-columns: minmax(0, 1fr)`). A rule in `@layer components` loses to a Tailwind utility on the same element (the zoom bar's `flex`), hence `!important` there. ActionMenu's default trigger had `size-7`, which beat the coarse-pointer `.icon-button` size.
- Checked: web typecheck, full smoke with a new phone step (layout is mobile, no sideways scroll, drawer opens another page and closes, Edit ⇄ Preview shows pages). Not checked: the Android build and real touch devices.

### System fonts on desktop, 2026-12-02

- Asked for: the desktop app should use system fonts. The world kept every font as loaded bytes (`Vec<Font>`), which is fine for the few embedded and store fonts but not for a system's hundreds of faces. It now uses `typst-kit`'s `FontStore` (0.15.1, default features off, so WASM-safe): each slot holds a source and loads on first `World::font` call. `add_font` pushes loaded fonts as before; `add_font_files` pushes `FontPath`s.
- The scan (`typst_kit::fonts::system`, fontdb with fontconfig) runs behind `mycel-world`'s `system-fonts` feature, enabled only by the desktop app's non-mobile dependencies. It runs once per app run, warmed on a thread in `setup`, kept in a `OnceLock`, and added to each engine as it is made. Embedded fonts come first in the book, system fonts after.
- Portability: a page using a system font compiles locally but not on another machine without it, the same as the `typst` CLI. The store fonts and uploaded fonts still travel with the workspace.
- Checked: clippy `--workspace --all-targets` (re-checked after touching the files), `cargo test --workspace` (155, new `tests/system_fonts.rs`: picks an installed family, compiles without "unknown font family"), WASM build. Not checked: the desktop app run itself (scan time on this machine is in the app log), macOS/Windows.

### Portal file dialogs, in-app questions, 2026-12-02

- Asked for: use the xdg portal. `tauri-plugin-dialog` 2.8.4 defaults to `gtk3` (rfd's GTK file chooser); `default-features = false, features = ["xdg-portal"]` uses org.freedesktop.portal.FileChooser instead (rfd falls back to zenity for files only if the portal fails). The CEF spike needed the same switch: GTK 3 from rfd segfaulted in `gtk_init_check` next to CEF's GTK 4.
- Catch: rfd's portal backend has no message dialogs. It runs `zenity` and answers Cancel if that's missing, which would bring back the silent "no" that `dialog.rs` was written to avoid (WebKitGTK never shows `window.confirm`). A `<dialog>` in the page works everywhere, so the three desktop questions use the app's `ConfirmDialog` now. The close prompt still holds the window: Tauri's JS `onCloseRequested` awaits the handler before destroying the window.
- Checked: web typecheck, clippy (`mycel-app` re-checked after a touch; `cargo tree -i rfd` shows no `gtk3` feature), full smoke (delete confirmation shares `ConfirmDialog`). Not checked: the desktop app by hand (the GPUI spike was building, so no release build ran in parallel).

### Android: empty pages after switching, 2026-12-02

- Reported: on Android the welcome page opens, other pages are empty. Logcat: `saving mycel-index failed: expected a raw body` for every write. Tauri's JS IPC tries the custom protocol first and falls back to `window.ipc.postMessage`, which Android always uses (its `WebView` can't pass a request body to the protocol); `process-ipc-message-fn.js` then JSON-encodes a `Uint8Array` as an array of numbers, arriving as `InvokeBody::Json`. Replies are fine on Android (sent through a channel as `new Uint8Array(...).buffer`), but `eval` replies (iOS/macOS, or no channel) would be number arrays, so the JS side normalizes too.
- Also fixed on the way: removing `mod dialog;` left its `#[cfg(desktop)]` on `mod engine;`, so mobile builds lost the engine module.
- Dev setup learned: Android 17 blocks apps from the local network (`run-as … nc` to the PC's LAN IP times out, loopback works), and `tauri android dev` with `--host 0.0.0.0` makes the app proxy to the LAN IP. `adb reverse tcp:5174 tcp:5174` + `--host 127.0.0.1` works. With USB and wireless adb both connected, name the device (`-s`). The release app (`eu.snoozyman.mycel`) and the dev app (`….debug`) are separate installs; only the debug one exposes `webview_devtools_remote_<pid>`, which Puppeteer can attach to after `adb forward tcp:9333 localabstract:…`.
- Checked: `cargo test -p mycel-app --lib ipc` (3 new tests), clippy, web typecheck, the user's phone.

### Deferred compile in edit mode, 2026-12-02

- Asked for: hold the `.typ` compile until it's needed. Edit mode still needs compile output (block crops of math/plugins/calls, heading looks and numbers, printed references, error placement), so the full compile is deferred, not skipped: 1.5 s after the last edit with no preview shown, immediately when the preview opens or before an export. Desktop barely gains (native warm compile ~3 ms); WASM on phones and the web does (~140 ms per compile at 5,000 blocks).
- Math and other rendered blocks keep up without the full compile: `Engine::render_snippet` compiles the page's main file with its `#include` pointed at `/block.typ` = the document's preamble (everything before the first block span: template import and show rule) + the block, then crops it with the existing `regions`. The template's title or abstract may render too, but only the block is cropped, so it looks as in the full document. What can differ until the full compile: equation numbers (counters), `#let`s defined earlier in the page. It restores the main file and doesn't touch `document`/`document_sources`/`page_keys`, so jumps and reused pages still refer to the full compile (tested in `tests/snippet.rs`).
- Rejected: KaTeX via a Typst→LaTeX translation (a second renderer that differs from the PDF); computing reference text ourselves (Typst counters, template numbering, CSL). References show the last printed text until the next full compile.
- Rejected: exporting only some pages' SVG when the preview is hidden. `reuse_pages` already limits SVG export to changed pages (1–3 per edit), so it would save little.
- Exports could have used a stale document even before (a render 120 ms behind); now `flushRender()` sends the pending render and the host's `pdf`/`html` await the in-flight one (`rendering` is set the moment the render message arrives, before the compile).
- Checked: clippy (changed crates re-checked), `cargo test --workspace` (161, 3 new), `bun run test`, typecheck, full smoke with a new step (edit mode, retype the display math: re-rendered in 464 ms with the status unchanged, so no full compile ran). Not checked: the desktop and Android apps by hand.

### Page switch jitter, 2026-12-02

- Reported with a screencast: switching pages jitters. Frame by frame (ffmpeg at 30 fps): one empty frame ("▶ Generated Typst" only), two frames of the IEEE page in the editor's default look (sans, "Introduction" unnumbered, math as `$ sum…` source), then the template's look. Causes: `release()` destroyed the editor before the next page loaded, and a page's look (heading looks, body font, block crops) only existed after its first compile.
- Fix: swap in one step after the next page loaded (old editor read-only meanwhile; superseded opens close their page), keep per-page looks (taking ownership of their object URLs so `clear` and later compiles don't revoke them), and hide a never-seen page until a settled compile. The first hide used `visibility: hidden`, which broke focusing a new page's heading (smoke caught it); `opacity: 0` keeps it focusable. The first settled check missed that a pass with a font still downloading renders in Libertinus: `looksReady` now needs `pending === 0`.
- Measured with a rAF probe (visible / blocks / body font / rendered math per frame): no visible frame in an intermediate state, first visit or revisit.
- Checked: typecheck, `bun run test`, full smoke. Not checked: desktop (WebKitGTK) and Android by hand.

### Inline calls and style marks, 2026-12-02

- Reported with a screenshot: `#text(purple)[hello]` typed in a list item stays literal text (the serializer escapes the `#`). Asked for both layers: typed calls become Typst, and common styling becomes real formatting.
- Rust (`mycel-doc-model`): five marks (`color` with `color`, `highlight` with optional `fill`, `smallcaps`, `sub`, `super`), nesting order between `strike` and `code`. `#text(..)` takes sizes and fonts positionally too, so only a colour argument counts (`is_color`: named colour, `rgb/luma/cmyk/oklab/oklch(..)`, `color.*(..)`, or a method on one); anything else stays `rawInline`. Serialized as `#text(<color>)[..]` (a `fill:` argument comes back positional). Tests: import of each, sizes stay raw, serializer output, render-identical round trip, adjacent colours stay apart.
- Editor: matching marks with Typst's named colours as CSS; input rules mirror the importer's decisions in TS (`styleMarkOf`, `isTypstColor`). Gotcha: Tiptap runs input rules on Enter with text "\n", so a rule ending in `\s` swallowed Enter and broke "a call alone on a line becomes a block" (smoke caught it); the rule now needs a typed space, and calls that are their whole paragraph are left alone.
- Found on the way: `.tiptap` computed `white-space: normal` (no Tiptap/ProseMirror stylesheet injected), so Chromium typed end-of-run spaces as U+00A0 (serialized as `~`) and dropped the space typed after an inline atom. ProseMirror requires `pre-wrap`; added with `break-spaces` like its own stylesheet.
- Checked: clippy (doc-model re-checked), `cargo test --workspace` (168, 7 new), editor tests (139, 9 new), typecheck, a browser probe (typed calls → purple text and a chip; Typst `Look #text(purple)[hello] and #emoji.face and …`; colour row sets `#text(teal)`), full smoke. Not checked: WebKitGTK and Android by hand.

### .mycel files, part 1, 2026-12-02

- Asked for: one file like a Word document, a zip with the `.typ` and its images; the template bundled with it; extension `.mycel`; Save on desktop defaults to it.
- Design: bundled packages are just page files under `packages/<ns>/<name>/<version>/`, the layout `typst --package-path` reads, so an unzipped `.mycel` compiles offline with the CLI and an imported one keeps its packages with no new storage. `MycelWorld::package_file` reads that folder before loaded packages and before requesting a download (`bundled_package_file`). `record_read` also notes package specs (comemo replays reads on validation, so warm compiles count too); `Engine::used_packages` keeps the last successful compile's list.
- First version left out all `@mycel/…` packages; the CLI check showed the built-in GitHub card then failed to import. Only `@mycel/sdk` is virtual (host-made), so only it is excluded; documents using it compile only in Mycel, as AGENTS.md already says.
- The world already had `package_paths`/`package_bytes` (template starters); the bindings use those (`usedPackages`, `packagePaths`, `packageFile` in WASM, `engine_used_packages`/`engine_package_paths`/`engine_package_file` natively).
- Checked: clippy, `cargo test --workspace` (4 new in `tests/bundle.rs`), `bun run test`, typecheck, a browser probe (IEEE sample → 10-entry `.mycel` with charged-ieee and github-card → import → compiles; `typst compile --package-path packages` on the unzipped file with an empty package cache), full smoke with a new step (Field notes → `.mycel` → import gives the same 5 files).

### .mycel files, part 2 (desktop), 2026-12-02

- The link machinery is byte-based (`Link.disk` compared with the file on disk), so a `.mycel` link needed no new state: `disk` is the zip, `saved` the source. `save_linked` now takes the bytes to write and the source separately; `file_save` reads a framed body for bundles (u32 LE source length, source, zip) instead of a big header.
- The bundle is built in the UI (`bundleOf`: `pageFiles.list()` + `engine.requestPackages()` + the serialized document), the same `exportBundle` as Export .mycel. The source comes from serializing the editor now, not from the worker's last compile, which can be an older error-free one; the worker only answers with packages (`requestPackages` resolves the next "bundle" reply).
- `tauri.conf.json` had uncommitted local edits (`--host 0.0.0.0`, reformatting); the association was staged with `git hash-object` + `update-index --cacheinfo` from HEAD plus only that entry, leaving those edits in the working tree.
- Checked: clippy, `cargo test --workspace` (desktop: `.mycel` arguments, opening a bundle as bytes, the framed body), web tests (export/unpack round trip, manifest fallbacks, no repeated packages), typecheck, full smoke. Not checked: the desktop app by hand.

### Open files vs workspace pages, 2026-12-02

- Asked for: make it clear what lives in Mycel's storage and what lives in `.mycel` files, and don't offer "Delete page" for a file. Model: a file stays a page record internally (its Yjs working copy and its link) but is marked with `PageMeta.file`, so nothing about editing, compiling or saving changed; only where it is listed and what its menus say.
- Decisions: no destructive-sounding action ever touches a file on disk (Close drops the working copy, Move into workspace unlinks); Save As on a workspace page moves it into the file (one source of truth), with Export .mycel as the way to keep a copy; Ctrl+S on a workspace page is Save As. A file not open in a pane is opened before Close, so its unsaved changes can be compared with the link's `saved` source.
- Checked: store tests (tree/recent/starred exclude files, clearing `file` brings a page back), desktop `remove_link` test, typecheck, `bun run test`, full smoke (web has no files: pages unchanged). Not checked: the desktop UI by hand.

### Templates with several starters, 2026-12-02

- Asked for: the user's laurea-templates package has two templates (thesis, long report) in one package; Mycel only offered `[template]`'s `main.typ`. Reviewed the package too: the starters imported 0.2.0 while the package is 0.2.1 (`install.sh` rewrites them on install, but the release zip and the README didn't), `lib.typ` re-exported internals with `*`, examples and CI shipped in the package, the README described a Universe install that doesn't exist, and the license (CC-BY-SA-3.0) suits content more than code. Fixed in that repo (four commits): versions plus a release-time check, explicit exports, `exclude`, `[tool.mycel] templates`, MIT with MIT-0 starters and a note that Laurea's logos are trademarks outside the license.
- Mycel: the starters list comes from `[tool.mycel] templates` (wins: names, thumbnails) or detection (a top-level `.typ` in the template folder that imports this package and has `#show: <function>` or `#show: <function>.with(`; plain example or include files don't qualify). No list for one starter, so every existing template behaves as before. The choice is asked after the package is loaded, so it works the same for Universe and My templates; the plugin parser ignores `templates` and plugins are only ever installed explicitly, so a template's `[tool.mycel]` doesn't make it a plugin.
- Checked: clippy, `cargo test --workspace` (5 new template tests), `bun run test`, typecheck, full smoke, and a browser probe uploading the real laurea package (dialog offers Thesis / Long report; Long report becomes a "Long report" page that compiles with `references.bib`). Not checked: a Universe package with several starters (none known), the desktop app.
- Then: the editor names the template above Document details ("Template · Long report · laurea-templates 0.2.1 · My templates"), with the options button beside it. Checked by typecheck, a browser probe on the laurea page and the full smoke.

### Desktop keystroke stall re-measured, 2026-12-02

- `?bench=5000`, release desktop app, native engine, WebKitGTK, two runs: keystroke p50 16 / 13, p95 19 / 19, max 27 / 183 ms; `keystrokeSync` max 3 / 5 ms. Before the compile performance review: max ≈ 4,930 ms and `keystrokeSync` ≈ 4,880 ms in every run. The stall is gone; the 183 ms max is asynchronous (its synchronous part was 5 ms).
- Cold compile 1,829 / 1,698 ms as the host reports it (576 ms when native compile landed), warm 3 ms. Not the system fonts: `cargo run -p mycel-world --release --features system-fonts --example profile -- 5000 3` (new flag) scans 1,103 faces in 150 ms and compiles cold in 533 ms, vs 520 ms without them. The cold round trip grew 1,317 → 1,991 ms, less than the host's `millis`, so part of it is time moved inside the timed span. Left as is.
- Gotcha: `pkill -f 'cargo tauri dev'` in a shell script also matches the script's own command line; use `pkill -x mycel-app` and `pkill -x cargo-tauri`.

### Desktop bundles, 2026-12-02

- Linux: `cargo tauri build -- -j 6` from the repo root → AppImage 134.6 MiB, deb and rpm 37.2 MiB each. Tauri's default `.desktop` (bundler `freedesktop/main.desktop`) has `Exec={{exec}}` with no field code, so file managers start the app without the file; fixed with a `desktopTemplate`. shared-mime-info (Arch) defines `.typ` as `text/vnd.typst` and has no `text/x-typst` alias. The deb's `Description` and the entry's `Comment` come from `bundle.shortDescription` (else the crate description).
- macOS/Windows can't be built here (dmg needs macOS, msi needs WiX on Windows), hence the GitHub Actions workflow `desktop-release.yml` (bun 1.4.5, wasm-bindgen 0.2.130 to match Cargo.lock, `@tauri-apps/cli@2.12.4` run from the repo root so `beforeBuildCommand`'s `--cwd apps/web` resolves).

### Multi-file documents, step 1: editable sources, 2026-12-03

- Design settled with the user (PLAN § 9): a Files rail inside the page (no chapter rows in the sidebar), local folder workspaces list Typst projects only, "Whole document" mode after the rail.
- Chose `Y.Text` for every text file now rather than converting chapters to blocks at import: lossless (byte-exact, BOM kept), and the engine needed no change. Block-edited chapters come with the rail.
- Smoke needs `screenshots/` to exist (gitignored); a fresh checkout fails at the first screenshot without it.

### Multi-file documents, steps 2–4: files rail, local folders, whole document, 2026-12-03

- **Rail built by a Sonnet subagent** to a brief (FilesRail, SourceFileView, AssetFileView, PageView wiring, smoke steps); the engine plumbing, store, desktop and folders stayed on the main model. While the agent ran I owned `useDesktop`/`usePageFiles`/`useShownFile`/`desktop.ts` and told it so, which avoided both of us "fixing" the same type errors.
- **Agent's finding:** the `citations` watch never re-ran after typing in a `.bib` (text edited in place doesn't change the files map). It now also follows `engine.filesRead`, and only assigns when the parsed list changed; without that guard the click-to-block smoke step failed about half the time with "Node is detached from document".
- **Dirty state for page files** is an in-memory set of page ids (`usePageFiles` `filesEdited`), set by local transactions on `files`/`sources` except origin `CONVERTING` (text → blocks when a chapter is first shown). Chosen over hashing every file on each check. Lost on restart: a page edited, not saved and reopened after a restart only shows main-document changes as unsaved.
- **Desktop save** asks once per save about every file changed on disk, instead of once per file. Files Mycel never read (exist, unknown) count as changed: the old `writeMissing` never overwrote anything, and this keeps that promise unless the user agrees.
- **clippy 0.1.100** added `map_unwrap_or` for `map(..).unwrap_or_default()` and `assert_is_empty`; fixed in `mycel-world`/`mycel-doc-model` (separate chore commit). The `assert_is_empty` suggestion writes `[] as [T; 0]`; a named `NO_FILES` constant reads better.
- **Headless Chromium has `showDirectoryPicker`**, so the smoke's page menu now includes "Export to folder…".
- **Measurements:** web tests 61 + editor 142 + store 58 + engine 38 pass; Rust workspace tests pass (desktop app 83, of which 11 new in `project.rs` and 6 in `store.rs`); smoke passes with the new "whole document works" step. The desktop app itself wasn't run.

### Resizable sidebar and rail; Split as a preview pane, 2026-12-03

- **The "unsaved" dot on main.typ after Ctrl+S** wasn't a dirty flag: the files rail marked the entry file with the accent ● it also uses for nothing else, which reads as "unsaved". Now a muted "entry" badge. The desktop dirty check itself (`filesEdited || source !== saved`) was already right.
- **Split = editor pane + preview pane** (user's choice over a resizable in-pane split). The pair lives in the layout (`PaneSlot.previewOf`), not in `PageView`: a preview pane is a normal pane held in preview mode, so focus, closing, the divider and the saved layout all reuse the two-pane machinery. The editor pane renders as Edit (block renders + idle compile) to avoid two full compiles per keystroke; entering Split flushes one compile so its block renders are current.
- **Found a real bug:** `DocAttrsSync` used its module-wide `PluginKey` as the Yjs transaction origin and skipped observer events with that origin, so a second editor on the same page dropped the first one's template/default-args changes. Has existed since two panes could show one page; the preview pane made it the default case. Per-view origin object now.
- **Gotcha: the dev server doesn't pick up edits in `packages/editor`.** A running `vite` (here started by `cargo tauri dev`) kept serving the old `doc-attrs.ts`. A second server with `bunx vite --port 5175 --bypass-lock` (no `--force`, so the shared deps cache stays alone) served the fix; `bun e2e/smoke.ts http://localhost:5175/` runs against it.
- **Smoke changes:** with a preview pane open, the DOM holds two `.doc-editor`s (the preview pane's is hidden), so counts filter on `checkVisibility()`. A new preview pane has a cold engine, so steps that need its SVG wait for it. Two editors at half width each are wider than the old in-pane split, so "both panes edit one document" now moves the caret with Ctrl+End instead of clicking a paragraph (the click landed on a reference and opened its source).
- **Measurements:** editor tests 143 pass; smoke passes with "resizing works" and "split opens a preview pane".
- **Review pass (advisor) caught what the smoke didn't:** preview-pane position jumps (outline entries) went to the editor pane, which has no preview to scroll, so they now scroll the preview pane itself; the diagnostics "reveal" button routes to the editor pane; and the preview pane now mirrors the editor's shown block file and whole-document mode (`syncPreview`), because `jumped.file: null` and `cursor.path` are relative to the shown file. Text files and images aren't mirrored (a hidden duplicate `.bib` view broke the smoke); a jump then names the preview's file instead.
- **Second cause for "unsaved after Ctrl+S":** `useDesktop.dirty` compares `engine.source` (last full compile) with the saved source; with the compile deferred (edit mode, and now the editor beside a preview pane) it read dirty for up to 1.5 s after saving. `write` now calls `render(0)`.
- **Unverified:** a preview click inside a chapter with the chapter shown, and the caret following into a chapter, have no smoke step; the desktop app wasn't run. `bun run test`: 143 + 38 + 58 + 61 pass.
- **Preview pane reverted the same day.** The user's screencast (desktop): the preview followed typing in ~0.1–0.2 s, but the header status and the unsaved dot only moved ~2 s after typing stopped, and at once on Ctrl+S. Cause: the editor pane kept Edit mode's deferred compile so as not to compile twice per edit; the status and `dirty` read that engine. Rather than pay a second compile (or rewire status/dirty to the preview pane), went back to the in-pane split with one engine, and made its editor/preview boundary a `ResizeHandle` (generalized with `unitsPerPixel`/`step`/`valueText` so it can size a share instead of pixels). Kept: the `DocAttrsSync` fix, the save-compiles-at-once fix, sidebar/rail resizing.

### Exports on Android, 2026-12-03

- **Symptom:** exporting (PDF, HTML, zip, `.mycel`) on Android did nothing. `saveExport` only uses the native dialog when `desktop.active`; elsewhere it fell back to a blob `<a download>` click, which the Android `WebView` drops silently (Tauri sets no `DownloadListener`).
- **Fix:** `downloadFile` is now async and, in the Tauri mobile app, invokes a new mobile-only `file_save_bytes` (`export.rs`). It opens the system save picker through `tauri-plugin-dialog` (Android `ACTION_CREATE_DOCUMENT`; cancel → `None`) and writes the bytes to the returned `content://` URI with `tauri-plugin-fs` (`Fs::open` → `ContentResolver.openAssetFileDescriptor`, mode `wt`). Both plugins are now dependencies on Android/iOS too and are registered there. The Rust-side calls need no capability entries; only JS plugin commands do.
- **Chosen over a share sheet:** that needs custom Kotlin; the save picker comes with the plugins already in the lockfile (the dialog plugin depends on fs).
- **Android clippy was red before this:** `store::Link` and the link methods are unused on mobile (files are desktop only). Moved them into their own `impl Store` with `#[cfg_attr(mobile, expect(dead_code, ...))]`.
- **Checked on a phone** (WebView 158): the save picker opens and the file is written. Android sends a `Uint8Array` as a JSON number array (`ipc::body` handles it), so a large PDF is slow to hand over but works the same way the engine commands do.
- **"Export to folder" crashed the app** on the user's phone (WebView 158.0): `NullPointerException` in the generated `RustWebChromeClient.showFilePicker` (line 413, `intent.type!!`). A folder request (`showDirectoryPicker`, which this WebView now has, or `<input webkitdirectory>`) yields an intent without a MIME type. The code is the same in every wry up to 0.58.2, and `gen/.../generated/` is rewritten on each build, so the fix is on the web side: `isTauriMobile()` (`connect.ts`), `canPickFolders()` (`pickFiles.ts`), which hides import "Folder…" and "Upload folder…", and `pickFiles({directory})` resolving `[]` there, plus local folders unsupported on Tauri mobile. Worth an upstream wry issue.
- **Toasts** (user request: tell the user about important actions). `notify()` was status line + announcer only, easy to miss and nearly invisible on a phone. Added `useToasts` + `ToastStack`: bottom-centre, max 3, 4 s (8 s for messages that read as errors), a repeated message restarts instead of stacking. **First version had a dismiss button and blocked clicks:** the smoke's math-block click landed on a toast. Toasts are now `pointer-events: none` and `aria-hidden` (the announcer already speaks them). Smoke passes.
- **"No notification" on the phone, though the export worked:** the announcer read "Exported Welcome to Mycel.zip" and the build had `ToastStack`. The first toast style (surface grey on the dark canvas, `text-sm`, 4 s) was nearly invisible next to the page's bottom chip and appeared just as the picker closed. Toasts are now inverted (`bg-ink text-canvas`, light on dark and dark on light), `text-base font-medium`, 5 s; errors get a danger start border. Checked on the device by injecting a toast through WebView remote debugging (`adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>` + `puppeteer.connect`). Note: `@theme inline` means `--color-*` don't exist at runtime; the runtime vars are `--text`, `--bg`, ...
- **Toasts moved to the top and made dismissable** (user request). Each toast is one `<button>` ("Dismiss: …"); the stack around it lets clicks through. The cost: a toast covers whatever is under it for up to 5 s, and the smoke's click on the files rail right after an import hit the "Imported …" toast. The smoke now hides toasts with injected CSS (`html:not([data-smoke-toasts]) .toast-stack`) except in a new "toasts work" step (appears near the top, a tap removes it). Smoke passes.

### OpenCloud: no sidebar, New in the ⋮ menu, 2026-12-04

- **User request:** drop the documents sidebar inside OpenCloud; put a New button in OpenCloud's top-bar ⋮ menu (Open / Save / Save as / Share…) that asks for a name first and creates a `.mycel`.
- **Sidebar:** `App.vue` no longer sends `documents` (nor handles `open`/`create`), so the embed never shows its sidebar or its New items. The embed protocol is unchanged; `e2e/bundled.ts` still exercises it with a simulated host.
- **Menu:** the wrapper's ⋮ menu is `AppWrapper`'s `dropDownMenuSections`: primary = open-with + Save + Save as (fixed), then the `global.files.context-actions` extensions by category (secondary, Download/Delete, quaternary). Read in `@opencloud-eu/web-pkg/dist/web-pkg.js` (the `Lt` computed in the `AppWrapper` setup). `newDocument.ts` registers a `secondary` action there whose `isVisible` is true only on the `mycel` / `mycel-bundle` routes, so the Files app's context menus don't get it. Its handler gets `{ space, resources: [openFile] }`.
- **Dialog:** `useModals().dispatchModal` with `hasInput`, default `Untitled document.mycel` with the base selected; `.mycel` is added if left off. Created next to the open file with `overwrite: false`; a 401/403 there falls back to the personal space's top; a taken name shows an error message. Opens by a full page load (`documents.ts` `openNew`, shared with `create`). A user-typed name is kept by auto-naming (only "Untitled document" names follow the title).
- **Unverified:** not deployed; the menu item, the dialog and whether the modal stays open on a failed confirm need checking in real OpenCloud.
- **"Leave site?" on New, and the file created but not opened** (user report, same day). Opening the new file was a full page load (`location.assign`) from inside the dialog's `onConfirm`. OpenCloud runs that confirm as a loading-service task, and that service adds a `beforeunload` warning while any task with `warnBeforeUnload` (the default) runs (`web-pkg/dist/Yjs-*.js`, `addTask`). So the browser asked to leave with no edits, and "Stay" left you on the old file with the new one created. Fix: `createNamed` opens by a route change (`open`, `router.push`). The wrapper reloads on a new file context (its watch on `path::itemId`) and asks about unsaved changes only when dirty. `App.vue` keys the frame by `resource.id` and resets its per-file state (opening title, given name, loaded bytes) when the file changes, in case the component is reused. The full reload was only there to refresh the old sidebar.
- **New saves first** (user request). `App.vue` now takes the wrapper's `onSave` as a prop (it awaits the save; Mycel's `save` message calls it too, in place of the `save` event) and registers "save if dirty" in `openEditor.ts`; `newDocument.ts` awaits that before creating the file, so moving to it doesn't ask about unsaved changes. A failed save shows the wrapper's error and then its own unsaved-changes prompt. Not covered by e2e (needs real OpenCloud).

### Renaming a file from the header, 2026-12-04

- **User request:** clicking the file name next to the star (e.g. `asda.mycel`) renames the file, in OpenCloud and for local files on desktop.
- **Header:** `AppHeader.vue` turns the file badge's name into a button when `canRenameFile`; it opens an inline field with the stem selected (the extension shown after it, unchangeable). Enter or blur commits, Escape cancels; an empty name or one with `/` or `\` is ignored.
- **Embed:** new embed → host `rename { name }` (`embed.ts`, `useEmbedHost.rename`, not sent read-only). The OpenCloud `App.vue` checks the name (same extension, plain, file may be renamed), moves it with `moveTo` (shared with auto-naming: WebDAV MOVE without overwrite, resource store update, `renamed`), shows OpenCloud's error when taken or refused, and sets `userNamed` so auto-naming leaves the file alone.
- **Desktop:** `link_rename` → `rename_linked` (`files.rs`): same folder, same extension, refuses a taken name (a case-only change on a case-insensitive disk is allowed: compared by `canonicalize`), holds `LINK_WRITES`, then `Store::move_link` updates only the path so the known disk bytes and the project's `link_files` stay. The UI updates the page's `file`, the open link, re-syncs the watcher, and records the path in Open Recent (the old path stays there). Three Rust tests.
- **Checks:** clippy clean, desktop tests 93 pass, the OpenCloud e2e has a new step (header click → type → Enter → `rename { name: "My notes.typ" }`), `apps/web` embed e2e passes. **Not run:** the desktop app itself, and the rename in real OpenCloud.

### Typst Universe template sweep, 2026-12-04

- **User request:** run every Universe template in headless Mycel, screenshot it, report what works, and have Fable plan improvements to compatibility and to how blocks look and behave. The plan is `docs/template-compat-plan.md`; the data (`report.md`, `rust.jsonl`, `ui.jsonl`, `passes.jsonl`, `shots/`) is in `~/dev/mycel-template-sweep/`, outside the repo.
- **Tools:** `examples/templates.rs` gained `--all --json <file> [--limit N]`, which writes one JSON line per template and resumes. Each line has compile status, round trip, block census, what raw blocks start with, function names, fonts asked for and compile passes. Archives are cached in `~/.cache/mycel-sweep/packages`. `apps/web/e2e/template-sweep.ts` starts each template from the gallery in a fresh browser context against `bun run dev`. It takes the first starter of multi-starter packages, records editor and preview facts, and shoots a split view plus a 2400 px Edit view. It resumes and relaunches Chromium if it dies. `apps/web/e2e/template-report.ts` aggregates both passes into `report.md` and `summary.json`.
- **Numbers (937 packages, newest version each):**
  - 870 starters compile unmodified, 64 don't (upstream), and 3 lack `[template]`.
  - 94% of compiling starters render identically after the round trip.
  - Only 40% have their template header recognised.
  - 37% are mostly raw Typst.
  - In the app, 842 of 870 settled, 391 show the missing-fonts banner and 15 show diagnostics the Rust pass didn't.
  - The sweep took about 3.5 s per template at concurrency 2.
- **Bug found:** `compileSettled` (`packages/engine/src/index.ts`) stops after 10 passes, while 28 templates need 12–18 (package dependency chains and fonts). The status then stays "Fetching N…" forever with nothing in flight, and the preview never renders. Not fixed yet; see plan A1.
- **Found by the review, checked in code:** documents whose template header isn't recognised (522 of 870) are previewed inside Mycel's default template (`previewMain`), so their options form shows the default's 10 fields. `mycel-plain` returns `none` for an empty join, which breaks free-cv.
- **Gotchas:** background jobs die when the agent runtime restarts, so run long sweeps with `setsid nohup`. zsh doesn't word-split `$VAR`; use `${=VAR}`.

### Settle loops go on while they make progress, 2026-12-04

- **Plan A1** (`docs/template-compat-plan.md`). `MycelEngine` has one private `settle(step, onRound)` used by `compileSettled`, `templateStarter`, `packageFunctions` and `pluginManifest`. It fetches only the requests that are new in this loop and stops when nothing is left, when a round brings nothing new (no progress), or at `MAX_SETTLE_ROUNDS` (50). Each loop used to stop at a fixed 10. The other three throw `couldn't load <what>` when requests are left.
- **`compileSettled(onPass)`:** `onPass` now gets `(output, last)`. The host's final `rendered` message has `pending: 0` and `unresolved: [...]` (`describeRequest`: package spec, `font …` or URL). The status reads "Couldn't load …" instead of "Fetching N…" forever, and everything that waits for `pending === 0` treats the compile as finished.
- **Checked:**
  - Engine tests: a 15-level package chain settles (16 passes) and a 60-level one stops at the cap with `chain-50` left.
  - The 28 templates that never rendered in the sweep all compile in the app now, in 0.5–3.2 s.
  - `bun run test` and `apps/web` unit tests pass, and the build and `e2e/embed.ts` pass.
- **Smoke:** `bun run smoke` fails at the `.mycel` export step because it expects 7 entries and `.mycel/thumbnail.png` (commit 48c2466) makes 8. That test predates this change.
- **Mistake fixed:** an early `cargo fmt -p mycel-doc-model` rewrapped the crate. This repo isn't rustfmt-formatted, so don't run `cargo fmt`. Restored from HEAD after checking that the diffs were formatting only.

### Documents that lay themselves out skip the default template, 2026-12-04

- **Plan A2.** `ownsLayout` (`apps/web/src/utils/ownLayout.ts`) is true for a page without a template header whose top-level raw Typst blocks `#set page(..)`, or apply a `#show:` everything-rule while some block `#import`s. That's a template Mycel didn't recognise as the header, such as ilm, whose `#set text` sits between the import and the show. A bare `#show: columns.with(2)` in a document that imports nothing keeps the default template. The narrower rule is deliberate, so ordinary pages aren't affected.
- **Effects:**
  - `previewMain` leaves the default template out for such documents.
  - `useTemplateState.ownLayout` (set in `sync`) makes the editor follow the body font Typst used, as for templated pages.
  - The options form says the document sets up its own layout instead of offering the default template's 10 fields. The menu item stays, because the desktop menu and the smoke test list it.
- **`mycel-plain`** (`preview-checkboxes.typ`) now ends with `+ ""`, because an empty `.join()` is `none` and `.trim()` failed (free-cv). Checked in the WASM engine that `().join() + ""` trims to `""`.
- **Checked:**
  - 6 tests in `apps/web/test/own-layout.test.ts`.
  - The app sweep on the 15 templates that showed diagnostics plus controls: adaptable-pset, nova-pset, free-cv, vocabulo, tum-tastic-thesis and minimal-thesis-luebeck are clean.
  - badformer still panics inside cetz, so that guess was wrong.
  - The 7 file-not-found ones are A5.
  - ilm's preview is its own cover page now.
  - Templated pages (charged-ieee, academi-notes-gr) keep their options.
  - The smoke test passes up to the old `.mycel` thumbnail step.
- The architecture page (wrapper and settle loop) was updated and republished.

### Template header with its setup statements (A3, B1, B2), 2026-12-04

- **What:** `Template` gains `preamble` (the setup statements before the `#show:`, verbatim and in order: comments, more imports, `#let`, `#set`, selector `#show` rules; `""` is a blank line) and `importAt` (how many come before the template's import). `import.rs` `detect_template` walks those statements and resolves the template function against every import: an explicit item beats a wildcard, and a `#let` of the same name or a built-in such as `columns` (`BUILTIN_TRANSFORMS`) doesn't count. Of several `#show:` rules the first with arguments wins (abiding-ifacconf's `#show: ifacconf-rules` stays in the preamble). A `;` after the show is dropped. The serializer writes the statements back in place.
- **Leading comments stay in the header** (in the preamble, before the import). Before, they moved into the body after the `#show:`, and with many more headers recognised, that changed rendering (rasko-europass: a body of only comments).
- **B1, a first cut:** the front matter has a collapsed "Setup · N lines" box above Document details, with the statements as code (one box for the lines before the import when there are any, one for the lines before the show). `useTemplateState.savePreamble` writes it back. A browser check put `fill: rgb("#123456")` into ilm's `#set text(..)` there, and the compiled page's SVG then had that colour.
- **B2:** raw blocks that only set up (`utils/setupSource.ts` `isSetupSource`: `#import`/`#let`/`#set`/`#show` and comments, continuation lines indented or starting with a closing bracket) get no preview crop in `renderedBlocks`.
- **Front matter:** a multi-line code argument is edited in a textarea. A one-line input joined the lines, so a `//` comment inside (ilm's `authors`) would swallow the rest of the value.
- **Measured** (`templates --all`, 937 packages):

  | | before | after |
  |---|---|---|
  | compiling | 870 | 871 |
  | header recognised | 348 (40%) | 674 (77%) |
  | identical after round trip | 820 | 821 |
  | mostly raw (≥ half the top blocks) | 258 | 212 |

  No template lost its header, and none newly differs. In the app (8 templates, from ilm to abiding-ifacconf), all settle with no diagnostics and show the template line, the Setup box and the fields.
- **Sweep memory:** the full sweep grows past 4 GB in one process, and with the dev server and Chromium running it set off the OOM killer (it took the dev server too). Run it in chunks, each in its own scope: `systemd-run --user --scope -p MemoryMax=4G … --limit 60` in a loop. It resumes from the JSONL.
- **Smoke passes again.** Importing a `.mycel` in the browser goes through `expandZips` (zip import), which kept `.mycel/thumbnail.png` as a page file ("Imported … with 6 files"). It now drops Mycel's own folder like the manifest, with a test.

### Starter files (A5), 2026-12-04

- **Sibling starters:** `template_starter_for` (`typst-world/src/template.rs`) left out every other starter's main file, even ones the chosen starter `#include`s (vienna-tech's `sections.typ` applies the template too, so `starters()` counts it as a starter). Now a starter file is left out only when no kept file names it, followed transitively: tlacuache's `main.typ` → `capitulo1.typ` → `seccion1.typ`.
- **Starters that name their own file** (min-manual `read("manual.typ")`, thyme `path("site.typ")`): the entrypoint becomes the page's main file, so that name didn't exist. When the source names its own file in quotes, the page gets a copy of it under that name. It's a snapshot: edits to the page don't reach it. A live alias would need new page state and still break in exports, where the main file is `main.typ`.
- **Measured** in the app on the 7 templates (kzn-ma, mtt-thesis, tlacuache-thesis-fc-unam, tudelft-thesis-novanext, vienna-tech, min-manual, thyme): "file not found" diagnostics 7 → 0. Two tests were added in `typst-world/tests/template.rs`, plus one for the self-copy.

### Page cards and column crops (B3, B4), 2026-12-05

- **B3, whole pages:** a call that drew nothing of its own source but filled pages (a template's `#cover()`, a touying title slide, an `#include`d chapter) gets those pages from `Engine::regions`, marked `PageRect.whole`. The editor shows them as a row of page thumbnails (`block-render[data-pages]`, `RenderCrop.page`). `foreign_pages` (`regions.rs`): the non-empty pages after the one holding the block drawn before it and before the one holding the block after it, with nothing of the call or later source on them.
- **Runs:** calls in a row with only comments or setup between them (`only_setup`) share those pages, one each, and the last takes the rest. Comment and setup ranges are passed over (in scut, the `// 封面` comment blocks had taken the cover). Each run claims only pages after the previous run's.
- **Guessing less:** with source just before a run that could have drawn but didn't, pages are counted from the back; with such source just after it, the last call takes one page; with both, nothing. This mostly matters when fonts are missing: modern-scut-thesis's text draws nothing in the browser (Times New Roman, SimSun), so its abstracts leave no trace and outline-page had taken the cover.
- **Includes:** an `#include` is a run of its own and takes every page with something from another project file on it (`Drawn.project`). kzn-ma's `#include content-file` had taken the title page the template draws; now it gets its 20-odd chapter pages.
- **`setup_end`:** what a template draws from its header (the `.with(..)` arguments, a `#let info = (..)`) lands on its cover, so source before the last selector-less `#show:` at the top doesn't count as the block before the cover.
- **Repeats:** a block drawn again on the next page in the same place with the same text (a slide's subslides) is shown once (`without_repeats`).
- **B4, columns:** `text_columns` finds two or more text columns on a page from where its text runs sit (most runs narrower than 70% of the area, 6 pt gutters, at least 3 runs and 20% of the width each). A block that fits in one is cropped to it (`crop_extent`). In the editor a crop is capped at `--render-pt` (1.6 px) per point, so a narrow column isn't blown up.
- **Checked:** 25 region tests (new: two-column width, cover page, subslide repeat, title slide with header arguments, three calls in a row, comments before a call, a call nested in a block, an include after a template's title page); clippy; all workspace tests; `bun run test`; the web tests and vue-tsc; smoke. The app sweep on 15 templates (the B and A5 sets) settles clean. Crops per template, before → after: boxed-sheet 23 → 23 (a first `only_setup` read only top-level nodes and dropped all 23 nested `#inline(..)` crops; it now reads the range at its own depth), modern-scut-thesis 15 → 7 (wrong whole-page claims gone), kzn-ma 1 → 35, tudelft-thesis-novanext 6 → 23, tlacuache 0 → 2, vienna-tech 4 → 8, thyme 0 → 1.
- **Debugging tip:** a headless dump without the web's font store draws almost no text for such templates, so check page claims in the app (`e2e/template-sweep.ts`), not only in a Rust example.

### The `#` menu lists only the template's own functions, 2026-12-05

- **User report** (screencast): typing `#` on a templated page listed thousands of `#fa-*` icons marked "template". The template imports fontawesome with `*`, and `Engine::package_functions` listed every function in the package's scope, whatever defined it.
- **Fix:** `FunctionInfo.reexported` (`inspect.rs`) marks functions defined elsewhere: in another package, or Typst built-ins (a closure's span is in the package; a built-in has a `def_site` and carries the span of the line that passes it on). `useTemplateState.slashItems` leaves them out. They stay in the list so the options form still finds a template function a thin template passes on.
- **Checked:** a new test in `tests/inspect.rs` (a package that imports an icon package with `*` and passes on `text`: own `theorem`, passed on `fa-down`, `fa-up`, `text`); `inspect` example on simple-inria-touying-theme (its 7 own functions) and tlacuache (4). The `inspect` example now sets today's date, as the app does, so packages that read `datetime.today()` import.

### No call box behind a block in its body, 2026-12-05

- **User report** (screenshot, dark mode): a display equation inside `#teorema(..)[..]` showed on a near-black band with coloured bars at its sides. The crop is a slice of the page, so it held the theorem box's light fill and border, and dark mode inverts crops.
- **Fix:** `Engine::editor_regions` (`regions.rs` `editor_regions`, `backdrops`, `strip_shapes`) returns the rects plus, for pages where it matters, the page's SVG without the shapes of boxes that cropped blocks sit in. A shape goes when it holds the block's items, isn't drawn by the block, isn't page-sized, and holds no body text from outside the block's top-level node (text from `#let`/`#set`/`#show` doesn't count: a title passed to a box prints with the span of `#title` in the `#let`). Its border lines go with it (same frame and span). Shapes are matched between the walk that finds them and `Frame::retain` by their order. Top-level blocks keep everything, and whole-page crops use the preview's page. The worker posts the SVGs as `plainPages`; `useEngineClient` crops those pages from them (keyed by page key and a hash of the SVG). WASM `editorRegions`, Tauri `engine_editor_regions`.
- **Checked:** 4 new region tests (box gone around math in a body, kept for a top-level call, a nested block's own red fill kept, a `#show:` wrapper around the whole body kept); clippy; workspace tests; web, editor and engine tests; vue-tsc; smoke; the 15-template app sweep settles with the same crop counts and no console errors. **Not yet seen** in the app on the reported page.

### Adding sources in the app, 2026-12-05

- **Asked for:** creating references in the app; chosen: a form for a source, and pasting BibTeX or a DOI.
- **`@` menu:** "Add a source…" is its last item (`ReferenceMenu`'s `addSource` option; id `ref::add-source`), the only one when nothing matches. It takes out `@query` and the host opens `SourceDialog.vue`: "Fill in" (type, authors one per line, title, journal/publisher/… by type, year, volume, pages, URL, DOI, key defaulting to first author + year, free among the page's keys) or "Paste BibTeX or DOI" (entries listed as the `@` menu shows them; a DOI alone is looked up at doi.org with `Accept: application/x-bibtex`, `utils/doi.ts`; doi.org and Crossref allow browser requests). Cancel puts `@query` back with the menu dismissed.
- **Where it goes:** `PageView.addSource` appends to the `.bib` the document's `#bibliography(..)` names (`bibliographyFiles`: blocks, raw Typst, template arguments), else the page's first `.bib`, else a new `refs.bib`, through `PageFiles.appendText` (an insert at the end of the file's `Y.Text`, so collaborators' edits merge). One entry is cited (`insertReference`); with no bibliography call a `#bibliography("<file>")` block goes at the end of the main document.
- **BibTeX (`packages/editor/src/bibtex.ts`):** `formatBibtex` writes one field per line in braces (unpaired braces dropped, month names as numbers: Crossref's bare `month=May` isn't a value Typst knows). Pasted entries are rewritten the same way with clashing keys suffixed (`freeKey`: b, c…). `bibtexEntries` (in `references.ts`) is the reader `parseBibtex` now uses.
- **Checked:** editor tests (+9, `test/bibtex.test.ts`), web tests, vue-tsc, smoke (new step: cancel restores `@lamp`, pasted BibTeX is cited and the bibliography lists "2 of 2 sources cited"); `typst compile` of form-style entries prints them (month `{5}` as May). **Not checked:** the DOI lookup and the new `#bibliography` block in the app.

### Block sources edit in place; empty blocks delete, 2026-12-05

- **Asked for:** editing a math block shouldn't look like a new block under its render; Backspace or Delete in an empty block should remove it.
- **`source-view.ts`:** opening a block's source hides its render (the field takes its place); the hidden render still follows live updates, so closing shows the latest. Backspace/Delete in an empty field removes the node (`remove`): the caret goes to `Selection.near` before (Backspace) or after (Delete); a removed last block leaves an empty paragraph; inline nodes leave the caret where they were. Next to another atom (a math block before), Backspace selects it, as ProseMirror does.
- **Checked:** smoke step (render hidden while editing, `/math` then Backspace removes the block).

### `sdk/` and `plugins/` at the top level; plugins at runtime, 2026-12-05

- **Folders:** `crates/typst-world/sdk` → `sdk/`, `crates/typst-world/plugins` → `plugins/`, each with MIT/Apache license files and a README (the SDK's functions; the plugin manifest format and how plugins load). `sdk.rs` still embeds the SDK (`include_str!("../../../sdk/…")`): it's the API plugins call and must match the engine.
- **Plugins at runtime:** the engine has no built-in plugin any more (`plugin::BUILTIN`, `builtin_plugins`, WASM `builtinPlugins`, Tauri `engine_builtin_plugins`, `EngineCore.builtinPlugins` removed). `apps/web/plugin-catalog.ts` packs each `plugins/<name>/` into the app's `plugins/` catalog: `index.json` (`{ plugins: ["@mycel/github-card:0.1.0"] }`) and `<name>-<version>.tar.gz` (the `tarGz` writer moved to `src/utils/tarGz.ts` so the Vite config can use it). The Vite plugin `mycel-plugin-catalog` serves them in dev (packed per request) and emits them in builds (app and embed); the service worker precaches them and hashes their bytes into its version. `withPluginCatalog` (`@mycel/engine`) fetches `@mycel/<name>` (not `sdk`) from there, `catalogPlugins` reads the index; `appFetcher` adds it, and `engine-host.ts` takes the always-installed list ("builtinPlugins" message, allowed hosts) from the catalog. Documents importing `@mycel/github-card:0.1.0` keep working, now through a package request.
- **Checked:** clippy; workspace tests (the sdk test now fetches the card as a package first); engine tests (catalog fetch, index filtering, unknown plugin, other packages pass through); web tests, vue-tsc; smoke (live card, `#` command, host allowlist); `vite build` and `--mode embed` emit `plugins/` and `sw.js` precaches it. **Not run:** the desktop app with the native engine.

### Comments stay out of the statement below them (A7), 2026-12-05

- **Change:** `Blocks.joinable` (`crates/doc-model/src/import.rs`) now records whether the last raw block is only comments (`comments_only`), and raw statements on consecutive lines merge only comment with comment and code with code. A note above `#set`/`#import`/`#show` becomes its own block, which `rawDisplay` shows as a comment; the statement shows as code or "Uses …". Serialization is unchanged (`tight` keeps the single newline), so `.typ` round-trips byte for byte. The plan's "attach it as a note on the next block" wasn't needed: a separate comment block already displays as one.
- **Measured** (full engine sweep, `~/dev/mycel-template-sweep/a7-rust.jsonl` against `a3b/rust.jsonl`, 937 templates): compiles 871 → 871, identical 821 → 821, no template regressed. Top-level raw blocks 3,403 → 3,998, because each mixed block splits in two: code heads that hid under `<comment>` now count (`#show :` 319 → 464, `#let` 285 → 370, `#import` 232 → 278, `#set page` 33 → 60). The plan's metric ("raw share down") counted the wrong thing: the win is fewer blocks shown as code, which the sweep doesn't measure.
- **Checked:** new test `importer_should_keep_a_comment_above_a_statement_as_its_own_block`, clippy, workspace tests, editor fixtures regenerated (9 change, all splits like chicv's margin note), engine/editor/web tests, smoke.

### Fonts: aliases and 23 free families (A6, steps 1 and 2), 2026-12-05

- **Aliases:** the font store's `index.json` can map a family to another family's name instead of files (`"times new roman": "tex gyre termes"`). For those the engine calls `aliasFamily(alias, target)` (`MycelWorld::alias_family`: the target's faces are pushed again into the `FontStore` with `FontInfo.family` set to the alias), loading the target from the store first when it isn't loaded, so the page renders without the unknown-family warning. Wired through WASM, the Tauri command `engine_alias_family`, `EngineCore`, `Fetcher.fontAlias` (`withFontStore`) and `document-fonts.ts` (the editor follows the alias). 53 aliases (`scripts/font-store.ts`): TeX Gyre for Times/Arial/Helvetica/Courier/Palatino/Bookman/Century Schoolbook/Avant Garde/Zapf Chancery and their Liberation/Nimbus/Croscore twins, DejaVu Sans Mono for Consolas/Menlo/Monaco and free monospace fonts not on CTAN (JetBrains Mono, Fira Code, Cascadia, Source Code Pro), Libertinus for Linux Libertine, New Computer Modern for Latin Modern/CMU, Source Sans/Serif Pro to the renamed 3/4.
- **Free families added** (all from CTAN, licences in the script header; 26 MiB, so the store is 36 MiB, which the desktop bundles and the OpenCloud app carry; user's call): Source Sans 3, Source Serif 4, Fira Sans/Mono/Math, IBM Plex Sans/Mono, Roboto, Noto Sans/Serif, DejaVu Sans, New Computer Modern Sans/Mono, Libertinus Sans/Math, STIX Two Text/Math, Inconsolata, Open Sans, Lato, EB Garamond, Font Awesome 7 Free/Brands.
- **Store keys must be the family Typst reads from the files.** Checked for every entry with the real engine (load the files, `aliasFamily("probe", key) > 0`). Two surprises: Inconsolata's CTAN files are family "Inconsolatazi4" (stored so, "inconsolata" aliases it), and the TeX Gyre Heros Cn files are family "TeX Gyre Heros" at condensed width, so the old `tex gyre heros cn` entry never matched anything, also not in the `typst` CLI (left as is; no condensed aliases, because an alias copies the whole family).
- **Typst warns for every unknown family in a font list** (`check_font_list`, `typst-library` `text/mod.rs:1576`), even when a later one resolves, so the banner overstates the harm. Not changed.
- **Measured** (UI sweep, `~/dev/mycel-template-sweep/a6-ui-v2/ui.jsonl` against `ui.jsonl`, 870 templates): missing-fonts banners 391 → 222, no template stopped compiling. 120 of the 222 name a CJK family (68 only CJK): SimSun 57, SimHei 54, KaiTi 32, Noto Serif CJK SC 29, Songti SC 26. Then Georgia 9, Font Awesome 6 Brands 8. The plan's target (under 150) needs CJK fonts (step 3, tens of MB each, not decided).
- **Measuring gotcha:** a dev server started before an engine change keeps serving the old WASM/glue to new pages. The first full sweep ran against one and showed aliased families in 128 banners; restart `bun run dev` after `build:wasm` before a sweep.
- **Also:** the GitHub card (`plugins/github-card`) showed nothing but a compile error when GitHub answered non-200: after many smoke runs the unauthenticated limit (60/h) ran out, `res.json.full_name` failed and the whole preview stayed on its last good render, which broke the smoke test's A5 step. The card now shows GitHub's message; test `github_card_should_show_githubs_message_when_rate_limited`.

### Template headers through module imports (A4, first part), 2026-12-05

- **Change:** the importer recognizes a template imported as a module: `#import "@x"` (bare), `#import "@x" as t`, and `#import "@x" as t: *`, with `#show: t.ieee` / `t.styles.ieee.with(..)`. Also a submodule imported by name (`#import "x.typ": tpl` + `#show: tpl.thesis`), kept as an item import with a dotted `name`. `Template.module` (serde-optional, so stored documents load) holds the name the import binds; a bare import's name is Typst's own `ModuleImport::bare_name` (`typst-syntax` `ast.rs:2439`), and the serializer writes `as` only when a bare import would bind a different name (it asks the same function). `resolve` matches a path's first segment; an import with a module counts only through it, and a wildcard import only answers plain names (the first pass let `#show: hm.setup` in clearly-hm resolve to polylux's `*`, and `glossarium.make-glossary` in quati-abnt to a re-exporting `*`).
- **Editor:** `templateWithImport` leaves module imports alone; `templateFunctionItem(fn, module)` inserts `t.fn(..)` (id `fn:t.fn`, which dedupes with used calls; dotted calls already import as function blocks); `templateCallee` gives the options form and the setup box their `#show: t.ieee`.
- **Measured:** engine sweep (`a4b-rust.jsonl` against `a7-rust.jsonl`, 937): template headers 715 → 750 (the plan guessed +54), none lost, compiles 871 and identical 821 unchanged. UI sweep of the 35 (fresh dev server and WASM): all compile (33 before), no console errors, page counts unchanged, 28 show their template's own options (clearly-hm 12, before polylux's). 7 show none: their template is a function in a submodule (`seminar-paper.project`, `homework.template`), which `packageFunctions` doesn't list; friendly-polylux and htl3r-da have package errors of their own (tiaoma, codly) and weren't in the old UI baseline.
- **Checked:** 8 new roundtrip tests (bare, aliased, `as t: *`, submodule item, module itself not a template, `#let` shadowing a path, wildcard not answering a path, an aliased template renders like the source), 2 editor tests; workspace tests 247, engine/editor/web tests, vue-tsc, smoke.
- **Left in A4:** closures (`#show: doc => conf(.., doc)`, quati-abnt and +37) and the `documentclass` family (+23); options for templates nested in submodules.

### app.getmycel.dev deployed, 2026-12-05
- `apps/web-host` `bun run deploy` at `3529903`: Worker `mycel-app`, version `bc8b752e`. Wrangler found 64 of 150 files already uploaded, so an earlier deploy existed.
- Checked live: `/` and `/embed` 200 with the build's `index.html`; `/` has `frame-ancestors 'none'`, `/embed` its own CSP (`https: http://localhost:*`). Every file in `assets/` returns 200 at its build size, with `max-age=31536000, immutable`; HTML is `max-age=0, must-revalidate`. `/index.html` and `/embed.html` 307 to their clean paths (Workers assets).
- The WASM is 25,998,892 bytes, ~210 KB under the 25 MiB per-file limit: the next engine growth needs `wasm-opt -Oz` or another home.

### Template headers through closures (A4, second part), 2026-12-05
- **Change:** `#show: doc => conf(title: [..], doc)` is a template header when the closure has one plain parameter, the body is a call to an imported function (by name or through a module), and the parameter is used once, as a bare positional argument. `Template.closure = { param, at }` (serde-optional) holds the parameter and the body's index among `args`; `args` are the call's other arguments, so the options form edits them as for `.with(..)`. The serializer writes `#show: doc => conf(` with one argument per line and the body back at `at`. Not read as a template: a body used twice or inside content (`[#doc]`), trailing content (`conf(doc)[..]`), two parameters, a block body, a callee through the parameter.
- **Editor:** the options form keeps positional arguments first and re-adds named ones, so `templateWithArgs` recomputes `at`: after the same number of positional arguments, or last if it was last. `templateShowLabel` gives the options dialog `#show: doc => exam(..)`.
- **Measured:** engine sweep (`a4c-rust.jsonl` against `a4b-rust.jsonl`, 937): template headers 750 → 785, none lost; compiles 871 and identical 821 unchanged; raw `#show:` blocks 431 → 402, raw `#import` 238 → 204. UI sweep of the 35 (fresh server and WASM): all compile, no console errors or font banners; 32 show options. 0 options: tracl (`acl` re-exported from `src/tracl.typ`, the submodule gap), sweet-graduate-resume and unofficial-uo-dissertation (their function takes only the body).
- **Left out:** 4 starters run a call between import and show (`#counter(heading).update(2)`, `#register-glossary(..)`, quati-abnt's `#glossarium.register-glossary(..)`, campanile's `#signature(..)`, which draws a page); taking calls into the preamble would hide content like campanile's, so it needs a rule first. meppp imports with a parenthesized source. academicv and imprecv close over a local `#let cvinit`; tntt and simple-handout over `documentclass` results.
- **Gotcha:** the engine sweep grows to ~6 GB by template 560; with the dev server running beside it the machine ran out of RAM and swap and stalled for an hour. Run the sweeps one at a time (the rest of this sweep finished in a minute once alone).
- **Engine size:** `opt-level = "z"` for the wasm profile measured at 23.56 MB (−2.44 MB, gzip 8.97 → 8.08 MB) but compiles ~25% slower (37-page document: edit-recompile 30 → 37 ms, cold ~420 → 555 ms); `wasm-opt -Oz` (binaryen 125 from npm, 4.5 min) 22.93 MB but gzip 9.19 MB. Kept "s"; the engine is 26,005,201 bytes, ~209 KB under the Workers limit.

### Template headers through `documentclass` (A4, third part), and comments in header arguments, 2026-12-06
- **Found first:** comments inside a header's arguments (`#show: conf.with(\n  // twoside: true,\n  ..)`) were dropped on save (`fn_args` skipped comment nodes), and every save indented a multi-line value's continuation lines 2 more spaces, which also changed a multi-line string (modern-xmu's `title-en`). The sweep's "identical" is render-based, so neither showed. Now `FnArg.comments` holds the comment lines above an argument, `FnArg.note` a comment after it on its line (with its space), `Template.argsEnd` the lines before `)`; the serializer writes a value's continuation lines as they came (`verbatim`). Two saves give the same file. The options form kept positional arguments first and rebuilt the named ones, losing their comments and order; `templateArgsFromForm` keeps each argument's place and comments. Fixtures: arkheion, basic-resume and calmly-touying gain the comments they had lost. Function blocks and marks still drop comments in their arguments (`CallArgs::plain`).
- **Change:** `#let (doc, cover, ..) = documentclass(..)` then `#show: doc` (or `doc.with(..)`) is a template header when `documentclass` resolves to an import before the `#let`, the `#let` is a destructuring of one call with no trailing content, and nothing rebinds `doc` in between. `Template.class = { pattern, show, at }` (serde-optional): the pattern and the show's function verbatim, and the `#let`'s place among `preamble`. `name`/`args` are the call's, so the options form and the signature lookup work as for `.with(..)`. That `#show:` wins even without arguments, so later `#show: mainmatter` stays in the body. The Setup box has a third section ("Before `#let (..) = documentclass(..)`"; `templateSetup`/`templateWithSetup`), so the `#let` keeps its place when setup lines change. Not a class: a `#let` with a comment after it on its line (the comment would be lost), a call to a local function, a plain `#let doc = ..`.
- **Measured:** engine sweep (`a4d-rust.jsonl` against `a4c-rust.jsonl`, 937): template headers 785 → 812, none lost; compiles 871 and identical 821 unchanged, and no template's result changed. Gained: the 21 starters binding `documentclass(..)` plus canonical-nthu-thesis, fuzzy-cnoi-statement, habaneraa-one-page-resume-zh, modern-szu-thesis, nutshell, poster-syndrome. No UI sweep this time: swap was full (rust-analyzer at 3.7 GB), so the sweep ran in chunks of 200 (`--limit 200`, it resumes) and the dev server stayed off.
- **Checked:** 6 roundtrip tests (comments above/after/at the end, a multi-line string twice, comments above a closure's body, a class header read and written byte for byte and compiling, `doc.with(..)` kept with new call arguments, three non-classes), 8 editor tests; workspace tests, clippy, editor/web tests, vue-tsc.

### Crops on a two-column page under a centred title, 2026-12-06
- **Bug:** in the charged-ieee starter every crop from II. Methods on (the right column of page 1) was page-wide, showing a strip of the introduction beside each block. `text_columns` joined runs whose extents touched, and the title's short centred second line ("Writing Process") crosses the gutter, so the two columns became one stretch, no columns were found and `crop_extent` fell back to the whole area.
- **Fix:** columns come from how many runs cover each point across the area: a gutter may be crossed by up to max(2, 5% of the narrow runs) runs; each column's extent is that of the runs inside its stretch. Test `regions_should_find_the_columns_under_a_centred_title_that_crosses_the_gutter`. Checked in the app: the Methods crops are one column wide.
- **Engine size:** the WASM is now 26,015,509 bytes, ~199 KB under the Workers 25 MiB limit.
- **Second case:** a short last column (a few lines after a `#colbreak()`) has fewer covered points than the crossing threshold allows, so runs are now assigned to a column by where they start, and must end before the next column's stretch. Test `regions_should_find_a_short_second_column`.

### Column blocks at the editor's full width, 2026-12-06
- **Asked for:** blocks cropped to one column of a two-column page (charged-ieee's Methods) showed at half the editor's width, small and ragged beside the editor's own full-width text.
- **How:** after the last compile pass of an edit, when some rendered block's crop is a column (`PageRect.column`, set by `crop_extent`), the worker compiles the whole document once more with `#set page(columns: 1)` inserted after the template header (`/layout.typ`, the shown document's source with the block spans shifted by the inserted bytes), and finds those blocks' regions in it (`Engine::layout_regions`, WASM `layoutRegions`, Tauri `engine_layout_regions`; the project's last compile and main are restored). Laying out the whole document rather than one block keeps figure, equation and section numbers right. A block takes the new rects only when none is a column and they are wider than the old crop; otherwise (a template that puts its body in `columns(2, ..)`, where the set rule is an error and nothing is found) it keeps its column crop. The result is cached by the variant's source, and the "regions" message waits for it, so typing doesn't flicker between widths (checked in the app by sampling the crops every 10 ms while typing). `layoutPages` carries the one-column pages' SVGs; the client crops them like the plain pages.
- **Cost:** one more full compile per edit, only for documents with a column block; it runs after the preview is posted, so the preview isn't slower, the crops arrive that much later. Not measured separately.
- **Pad fix:** a crop's 3 pt pad now stops halfway to the nearest output above and below (`neighbours`), so tight paragraph spacing (IEEE) no longer shows slivers of the neighbouring lines. Test `regions_should_keep_the_pad_off_the_lines_above_and_below`.
- **Tests:** `layout_regions_should_give_a_column_block_the_text_width_in_one_column`, `layout_regions_should_give_nothing_when_the_template_puts_the_body_in_a_container`.
- **Engine size:** the WASM is now 26,024,886 bytes, ~190 KB under the Workers 25 MiB limit.
- **Blocks that flow into the next column:** the last lorem before the references starts at the bottom of page 2's left column and goes on at the top of the right one. Its crop was the union of both pieces: the whole text area, with Table I and the references in it, and not a column crop, so the full-width pass skipped it. `rects_of` now gives such a block one column crop per column on the page, in reading order (`column_pieces`; not when an item of it spans columns), and the full-width pass then shows it as one text-width crop. Test `regions_should_crop_a_block_that_flows_into_the_next_column_once_per_column`. A block that crosses a page break in the one-column layout still shows as two crops with the page gap between them. WASM: 26,027,970 bytes.

### Rendered blocks at the editor's width and text size, 2026-12-06
- **Asked for:** blocks (tables especially) were shown smaller than the editor's text: a crop is capped at 1.6 px/pt (`RENDER_PT`, where 10 pt body text is the editor's 16 px), and IEEE's 514 pt text needs 822 px, so it was shrunk into the ~700 px column.
- **How:** the editor's document column is measured (`useEditorWidth`: ResizeObserver on the Tiptap DOM, points at `RENDER_PT`, floored to 10 pt steps, sent 200 ms after a resize settles, not while hidden) and sent as an `editorWidth` message; a change lays the last render out again. `editor_regions` now also reports the widest drawn area (`EditorRegions.textArea`: page width and left/right margins). When the template's text is wider than the editor, the layout pass's set rule becomes `#set page(columns: 1, width: left + editor + right, margin: (left: .., right: ..))`, so blocks lay out exactly as wide as the editor with text at its size, and top/bottom margins stay (test `editor_regions_should_give_the_text_area_to_lay_the_document_out_wider`). The pass now runs for any document whose text is wider than the editor, not only multi-column ones; templates that already fit pay nothing. Blocks rendered on their own while typing get the same rule after their preamble (cleared with the snippet cache when it changes), so a block keeps its size while it is edited; a shown chapter keeps the preview's crops.
- **Checked in the app:** charged-ieee at a 704 px column lays out at 440 pt and every block fills 702 px with text the editor's size; at a 1000 px window (472 px column) it relays out at 290 pt.
- **Margins come from drawn ink**, so they can be off by about 1.5 pt (a hyphen hanging past the margin); the text width set is exact either way.
- **Engine size:** 26,029,099 bytes.

### Local workspaces and workspace settings, 2026-12-06

- **Asked for:** workspace ids, creating local workspaces, and a Workspace settings dialog to hold the editor-look option (the template's text in the editor, or Mycel's own).
- **Store:** `WorkspaceRegistry` (`packages/store/src/workspaces.ts`) is a Yjs document `mycel-workspaces` in the same `DocStorage`, listing `{ id, name, prefix, createdAt }`. Opening an empty registry adds the first workspace, "Personal", with prefix `""`: its documents keep their old names (`mycel-index`, `mycel-page-<id>`), so existing data needs no migration. New workspaces get prefix `mycel-ws-<id>-`. `Workspace.open(storage, now, prefix)`; the index gains a `settings` map (`settings()`, `setSetting`, `observeSettings`; `editorLook` defaults to `"template"`). 5 new tests.
- **App:** the chosen workspace is kept in localStorage `mycel:workspace` (`workspace-choice.ts`); switching closes every pane's documents and reloads. `workspaceKey()` scopes the keys that name pages (last page, expanded folders, split layout, folder links) for prefixed workspaces. The sidebar switcher lists every workspace (current one ticked), "New workspace…" and "Workspace settings…" (`WorkspaceDialog.vue`). A new workspace starts with one Untitled page, not the samples. The embed and benchmarks keep one in-memory workspace and no registry.
- **Mycel's own look:** with `editorLook: "mycel"`, `PageView` uses the default template's editor style for templated pages and strips heading styles and body size from the template's looks; heading numbers stay. Rendered blocks (math, tables, crops) still show the template's output.
- **Assets** are one content-addressed store for all workspaces, so collecting unused assets adds the keys every other workspace uses (`otherWorkspacesAssets`).
- **Checked in an incognito preview:** a fresh device gets "Personal"; "Work" is created and opened with one page; switching back shows the samples; the IEEE page turns from TeX Gyre Termes to Inter in Mycel's own look.
- **Not done:** deleting a workspace, the desktop native menu entries (the sidebar switcher works on desktop), sync of the registry (Milestone 2).

### Context menus in the sidebar and the editor, 2026-12-06

- **Asked for:** right-click on a sidebar item to get its "⋯" menu, and a right-click menu in the editor with block and format actions.
- **Sidebar:** a right-click (or Shift+F10, the Menu key, a long press) on a page row or a Local files row opens that row's own "⋯" menu at the pointer. `ActionMenu.openAt(point)` places the popover by script at the point (flipped and clamped to the window; anchor positioning stays for the trigger) and moves focus to the first item, as the Modern Web Guidance context-menu guide recommends. `utils/menuPoint.ts` picks the point: the pointer, or the element's bottom-left for keyboard opens.
- **Editor:** `EditorContextMenu.vue` (an `ActionMenu` with `noTrigger` and `dense` rows like the block menu; mounted outside the document column, whose `zoom` and font would scale it and move it off the pointer). Right-clicking outside the selection moves the caret there first (an atom such as display math is node-selected). Items: Cut and Copy (with a selection), Paste (clipboard HTML through `view.pasteHTML`, else text), Format… (marks with ✓, Clear formatting; with a text selection), Insert block below… (a `/` paragraph after the top-level block, which opens the block menu there), Turn into… (text, headings, lists, quote, code; current one ✓), Duplicate block, Delete block. "Turn into…" and "Format…" swap the list in place with a Back item. Shift+right-click, touch long-presses and right-clicks in source textareas keep the browser's menu (spellcheck suggestions live there).
- **Block commands** are plain transactions in `packages/editor/src/block-actions.ts` (`blockAt`: a list item, else the top-level block; `deleteBlock` with `deleteRange`, so a list goes with its last item; `duplicateBlock`; `insertBlockBelow`), 7 tests.
- **Checked in an incognito preview:** the row menu opens at the pointer with focus inside; turn a paragraph into Heading 2; duplicate and delete display math; insert below a heading opens the block menu; Format… → Italic on a selection. The preview tool's right-click doesn't fire `contextmenu`, so the checks dispatched the event.

### Touch: Android selection bar items, block handle, no format bubble, 2026-12-06

- **Asked for:** on Android the system's long press and selection bar should win, with Mycel's formatting and block actions reachable from there; the format bubble over a selection should go on touch screens, its options moving into the context menu.
- **Android:** `MainActivity.kt` registers `MycelAndroid` (one method, `editorFocus(bool)`) in `onWebViewCreate`, which wry calls before the first page loads (`wry-0.57.4/src/android/kotlin/WryActivity.kt:44`). While the document has focus, `onActionModeStarted` adds "Format…" and "Block…" to the floating selection bar; each runs `window.mycelEditorMenu(list)` and finishes the bar in the callback.
- **Selection kept:** the menu remembers the selection it opened for and puts it back before acting (Android may clear it when its bar closes).
- **Touch detection:** the editor menu skips touch long presses using the last `pointerdown`'s type: WebView can send `contextmenu` without a pointer type.
- **Block handle:** `useBlockHandle` places a ⋮⋮ button beside the top-level block with the cursor on `(any-pointer: coarse)` screens while the document has focus (top in the zoomed column's own pixels: rect difference over the zoom); it opens the menu below itself. The pane gets more start padding there.
- **Format bubble:** on `(pointer: coarse)` it no longer shows by itself. Format… gained Colour… and Link… (they open the bubble's colour list and link editor, `FormatBubbleKey` provided by `PageView`), and the main menu offers Edit link… and Remove link with the caret on a link. Menus opened by touch use full-height rows.
- **Checked:** desktop preview (Format… → Bold, Colour…, Link… land on the selection, also after the selection is cleared); the user confirmed it works on the phone (release APK, WebView 158).

### Right-click on Starred, Recent and folder documents, 2026-12-06

- **Starred and Recent rows** open one shared menu (`Sidebar.vue`, `shortcutMenu`): Open, Open to the side (pages), Add to / Remove from starred. Right-click only: the same pages are in the tree, which has the full "⋯" menu.
- **Folder documents** (`FolderProjects.vue`): Open, and on desktop Show in folder (`LocalFolders.reveal` → `Desktop.revealPath`, which `showInFolder` now uses too).
- **Checked in an incognito preview:** Recent → Add to starred shows the Starred section; its row → Remove from starred hides it. Folder documents were type-checked only (they need a picked folder).

### Context menus closed on the right-button release, 2026-12-06

- **Bug (desktop app):** the menu stayed open only while the right button was held. Linux (WebKitGTK, Chromium) and macOS send `contextmenu` on the press; the release then ends a click that began outside the new popover, and `popover="auto"` light-dismisses it.
- **Fix:** `whenReleased` (`utils/menuPoint.ts`) opens the menu after the `pointerup` (or `pointercancel`) when the event came with the right button down; keyboard opens and release-time events open at once. Every context menu goes through it.
- **Checked:** a real right-click in the preview (Chromium on Linux) now leaves the sidebar and editor menus open; before, the same click showed nothing. The earlier preview checks dispatched a lone `contextmenu`, so they missed this.

### The "Mycel" menu and a settings cog at the bottom of the sidebar, 2026-12-06

- **Change:** the "Mycel ▾" app menu (Library, Keyboard shortcuts, About) moved from the header to a new `SidebarFooter.vue`, replacing the version line. Beside it, a cog (`Icon` "settings") opens Workspace settings; that item left the workspace switcher. The version is now the Mycel button's tooltip and part of "About Mycel".
- **Desktop:** the header used to hide this menu there because the native menu bar has the same items; the footer shows it everywhere except the embed (no workspace actions, no cog).
- **Layout:** the footer is `sticky -bottom-3` with negative margins, so it sits flush with the sidebar's bottom edge under the nav's padding and stays visible when the tree scrolls.
- **Checked:** in the preview the menu opens upward with its three items, the cog opens Workspace settings, and type-check is clean. `e2e/smoke.ts` now finds the brand at `.sidebar-footer .brand`.

### Importing .docx and Markdown, 2026-12-06 (branch `feat/import-documents`)
- **Design:** a new crate, `crates/convert`, with no Typst compiler, so it can run as its own WASM: the engine WASM is ~209 KB under the Workers 25 MiB limit and couldn't take it. Conversion targets blocks and lets `doc-model` serialize, so escaping lives in one place; tables (no block node) become a raw `#table(..)` whose cells are serialized by the same serializer. The web turns the document into a `.typ` import entry ahead of `planImport`, so everything after is the normal Typst import.
- **Sizes:** in the web build, `mycel_convert_wasm_bg` is 854,025 bytes (Vite: 347.79 kB gzip) in its own chunk; built alone it was 830,156, so building it with the engine (shared feature set) costs ~24 KB. Most of it is `typst-syntax`, pulled in by `doc-model`. The engine WASM is unchanged (26,004,605 bytes).
- **Fixtures:** `examples/import/sample.md` is the source (with the `.docx` files beside it); `pandoc.docx` is pandoc 3.11's `pandoc sample.md -o pandoc.docx`, `libreoffice.docx` is LibreOffice 26.8's DOCX export of pandoc's HTML of it (`soffice --headless --infilter="HTML (StarWriter)" --convert-to docx`). All three give the same block sequence, apart from the title heading both `.docx` carry, pandoc's image caption, and task lists (Word has none).
- **What the writers do differently:** LibreOffice writes bold and italic as character styles (`Strong`, `Emphasis`) and code as the `Source Text` character style and `Preformatted Text` paragraphs; pandoc uses `Source Code` paragraphs with line breaks and gives no page size (the text width then defaults to Letter less 1in margins, for image widths). Hyperlink character styles are ignored (their underline and colour are the link's look).
- **Gotcha:** `tight` on a block in this model means "one newline after this block", not list tightness; setting it on lists ran a heading into the list above. The converters don't set it.
- **Gotcha:** quick-xml 0.42 is `str`-based: entities arrive as `Event::GeneralRef`, text via `xml10_content()`, attribute values via `normalized_value(XmlVersion::Implicit1_0)`.
- **A real Word thesis template** (a university's, not in the repo) came out flat. Fixed, each with a unit test in `docx.rs`:
  - Word numbers headings through a list on the heading style (`numPr` in `Heading1`). The heading role now wins over the list. Any numbered heading adds `#set heading(numbering: "1.1")`. A heading with numbering turned off (`numId 0`: References, Appendices) becomes `#heading(level: n, numbering: none)[..]`.
  - Fields (`fldChar` begin/separate/end, `instrText`, `fldSimple`) are tracked across paragraphs:
    - A `TOC` with `\o`/`\u` becomes `#outline(title: none, depth: n)`, and one with `\c "Figure"` becomes an outline of that figure kind. The stale entries are dropped.
    - A `TOC` with `\t` (built from other styles) keeps its text.
  - A `SEQ` field marks a caption. It wraps the image before it, or the table after it, in `#figure(..)` with the caption on top for tables. Figure/Table names (also Finnish, Swedish, German) map to `image`/`table`; any other name gets its own kind ("Picture" → `kind: "picture"`). Typst then numbers them the way Word did.
  - A page break before a paragraph's text goes before it (Word starts a heading on a new page that way).
  - Spaces at the edges of marked text move out of the mark (`_Thesis template _` → `_Thesis template_ `).
  - Checked with the plain `typst` CLI: the whole template compiles, with the contents, figure and table lists filled in. The title page's look (big centred title) stays plain paragraphs. Converter WASM is now 864,381 bytes.
- **The `.docx`'s look as `template.typ`** (`crates/convert/src/docx/template.rs`). The page reads `#import "template.typ": template` + `#show: template` (the doc model's local-template header). The template sets:
  - **Page:** the last section's size, margins and page number. The number comes from a `PAGE` field in the section's default header or footer, which a section without its own inherits. Its alignment comes from `jc`, `ptab`, or the tabs before it (Word's Header style has a centre and a right stop).
  - **Text and paragraphs:** from the paragraph style holding the most body text, not Normal. LibreOffice writes body text as "Text Body"; its Normal has no spacing.
  - **Line spacing:** Word's `line` (240ths) becomes `leading: (m - 1) × 1.2em`, with ascender/descender as the line edges. Paragraph spacing is before + after + that leading: Word's line spacing opens the gap between paragraphs too, and Typst's spacing replaces the leading there.
  - **Headings:** each level's size, weight, colour and spacing (levels 1–3, plus deeper ones the document uses). The numbering pattern comes from the list on "heading 1" (`%1.%2` → `1.1`).
  - **Other:** caption text, list indent from "List Paragraph", and the language from the defaults.
  - **Fonts:** the font plus a look-alike Mycel serves. Liberation/Times → TeX Gyre Termes, Arial → Heros; otherwise by the font table's family (swiss → Inter, roman → Libertinus).
- **Sections:** an earlier section whose page differs (a cover with its own margins, front matter without numbers) gets `#set page(..)` with just the changed arguments where it starts. An unchanged section gets `#pagebreak(weak: true)`: a section break starts a new page, which put "Contents" back on its own page. `pgNumType start` → `counter(page).update`.
- **Caption sequences:** each keeps its own kind. Only "Figure" → `image` and "Table" → `table`; "Taulukko" is a sequence of its own in Word, and merging it into `table` listed the table twice. The supplement is always written out, since Typst translates "Figure" into the text language: "Kuva" under `lang: "fi"`.
- **Checked against LibreOffice's render of the original** (`soffice --convert-to pdf`, `pdftoppm`, side by side). Margins, text width, font, line and paragraph spacing, heading sizes and numbering, and page numbers all match: Introduction is page 5 in both.
  - **Still different:** the cover (logo, text boxes, big title) and the number-to-heading tab indent. Word also keeps a heading's 36pt space before at the top of a page, so Typst's text starts higher. Header text other than page numbers is left out, with a note.
  - Converter WASM: 913,427 bytes.
- **The cover page** (the user's Word screenshot as the target):
  - **Header and footer pictures:** a section's default header or footer with pictures (the logo, the colour bar) becomes `header:`/`footer:` in `#set page(..)`. The pictures are read through the part's own relationships (`word/_rels/header2.xml.rels`) and copied with the document's images. They are placed at Word's distance from the page edge: `header-ascent: 0%` and `align(top, pad(top: <header distance>, ..))`, and the same at the bottom. A page number in the same part becomes `context counter(page).display()`. A later section without pictures gets `header: auto` back.
  - **Centred paragraphs:** a plain paragraph with its own `jc` center/right becomes `#align(center)[..]` (a function block, editable). Neighbours aligned alike share one. Table cells and paragraphs holding a page break are left alone.
  - **Empty paragraphs:** a run of two or more becomes `#v(..)` of their height in Word: line (`m × 1.2 × size`, or exact) + before + after, per style (`Sheet::blanks`), with the paragraph's own spacing. A lone one is still dropped, since many documents (and LibreOffice around code) use one as a gap the paragraph spacing already gives. Space just before a page break is dropped.
  - **Placeholder text** (the "Placeholder Text" character style of content controls) keeps its grey; other character styles' colours are still dropped.
  - Checked against LibreOffice's render: the cover matches (logo, centred grey title and name, year near the bottom, colour bar). The thesis is 18 pages in both. Converter WASM: 926,446 bytes.
  - **Still different:** page 2's block of lines pushed right by a leading tab to a tab stop (tabs aren't converted), paragraphs' own spacing overrides (`spacing before="0"`), and the size set on a paragraph mark.
- **Leading tabs, own spacing, heading-number indent** (the three gaps left after the cover):
  - **Leading tabs:** tabs before any text no longer become a space. They take the paragraph to its tab stops (`w:tabs`), then to the default ones (`settings.xml` `defaultTabStop`, else 720 twips), as `#pad(left: ..)[..]`. Page 2's author block now sits at 9.2cm, as in Word.
  - **A paragraph's own spacing:** `w:spacing` on the paragraph (before, after, line) is compared with its style's, in tenths of a point. When it differs, the paragraph's wrapper gets `#set par(spacing: .., leading: ..)` at its start, with only what changed. A plain paragraph gets a `#block[..]` for it (`Role::Spaced`). Neighbours with the same layout share one wrapper. In a one-paragraph wrapper the spacing changes nothing, so `tidy` drops it (keeping a leading), unwraps a `#block` left empty-handed and joins matching neighbours. Typst checked: a `#pad`/`#block` keeps the outer paragraph gap and uses its own inside.
  - **Heading numbers:** the template's `set heading(numbering: ..)` becomes a function when Word's heading list has a tab after the number. It puts the number in a box as wide as the heading's indent (the heading style's `w:ind left`, else the list level's), less Typst's 0.3em gap. Headings and the contents now line up as in Word (0.76/1.02/1.27cm). Only the levels the document uses are listed.
  - Round trip checked (`to_json`): `#pad`, `#block` and `#v` import as editable function blocks, with the `set par` as a raw block inside.
  - **Paging:** the thesis now makes 17 pages to LibreOffice's 18. Up to page 5 they match. From page 6 Typst runs about half a page ahead, mostly because Word keeps a heading's 36pt space before at the top of a page (checked: plain heading numbering pages the same). The tighter references list then pulls the end up a page. Earlier today the totals matched by chance. Converter WASM: 941,513 bytes.

### Deleting a workspace, 2026-12-06

- **Where:** Workspace settings (the sidebar cog) has "Delete workspace…" when the device holds more than one workspace. A confirmation names the workspace and its page count; Cancel has the focus.
- **How:** `useWorkspace.deleteWorkspace` picks the next workspace and remembers it, closes the stores, takes the entry off the registry (`WorkspaceRegistry.remove`, which refuses the last one), then `Workspace.erase(storage, prefix)` removes every page document and the index. The list goes first: if erasing stops halfway, the leftovers are unreachable instead of a half-empty workspace. `forgetWorkspace` drops the `localStorage` keys ending in `@<id>`; the first workspace's plain keys stay (nothing else reads them). Then the app reloads.
- **Not erased:** assets are shared by all workspaces, so the deleted workspace's bytes stay until the next collection in another workspace drops the unused ones. On desktop, link records (page id → file) of the workspace's open files stay in the Tauri store; they name pages that no longer exist and are never read.
- **Checked:** store tests for remove (never the last) and erase (only that prefix's documents go). In the preview: created "Temp", deleted it from the cog, and the app came back in Personal with Temp's IndexedDB databases and `@id` keys gone and Personal's untouched. With one workspace left, the dialog offers no Delete.

### Releases 0.2.0 and 0.2.1, site download links, the AppImage menu spin, 2026-12-06

- **0.2.0:** the first release with workspaces, import, context menus and the font store. Tag after CI passes on the bump commit; the Release workflow makes the draft, published by hand.
- **getmycel.dev downloads:** the buttons link to `/download/<platform>`. The site's Worker (`apps/site/src/worker.ts`, `run_worker_first` for `/download/*` only) reads `version` from the latest release's `latest.json` (cached 5 minutes) and redirects to that file. A new release needs no site change; drafts are skipped. Unknown platforms or a failed lookup go to the releases page.
- **The AppImage spun at 100% CPU** when a menu opened (the workspace switcher, the Mycel menu), the menu never showed, and WebKit's watchdog killed the web process (SIGTRAP in `WatchDogQueue`). The AppImage bundles WebKitGTK **2.50.4** from the Ubuntu 22.04 runner; the dev build uses the system's 2.54, which is fine.
  - **Reproduced** with a 40-line C browser (`webkit_web_view_load_uri` plus a script run after load) compiled against the system headers and run on the AppImage's extracted `usr/lib` (`--appimage-extract`, the GTK apprun hook's environment, `cd usr` for WebKit's relative process paths), pointed at the dev server. CPU sampled with `top`.
  - **Cause:** `ActionMenu`'s fade (any transition, opacity alone too) together with `position-try-fallbacks`. Removing either stops it; removing the fade keeps the menus flipping at the window's edges. Menus now open without a fade.
- **0.2.1:** that fix.
- **0.2.2: Linux bundles built on Ubuntu 24.04.** 22.04's WebKitGTK 2.50.4 also ignored CSS `zoom` in element rects (`getBoundingClientRect` of a 500px element at zoom 1.5 gave 500), so clicks in a zoomed editor put the caret up to 58 characters off. 24.04 bundles 2.52.6, which gives 750 and hits every character (the same harness, on the extracted test AppImage from a hand-run Release). The cost: glibc 2.39, so Ubuntu 24.04+, Debian 13+, Fedora 40+. The new build logs "GStreamer element appsink not found" (no GStreamer plugins are bundled; Mycel plays no media).
- **CI fonts:** `font-store.ts` fetched 117 files one at a time with no timeout; a stalled CTAN mirror held a CI run for 32 minutes and a release job for 20+. Now 30-second attempts, 8 at a time (~7 seconds from empty), and the store is cached in CI.

### Workspaces and files on disk set apart in the switcher, 2026-12-07

- **Asked for:** a clearer separation of workspaces from local files and folders in the sidebar switcher.
- **Switcher (`SpaceSwitcher.vue`):** two named groups. "Workspaces" ("Kept by Mycel, saved as you type") holds the workspaces and New workspace…; "On this device" ("Files on disk, saved with Ctrl+S") holds Open files, each folder (its path on a second line) and Add folder…. The current item is checked in either group; before, files and folders never showed a check.
- **Icons and colour:** a stacked-layers `workspace` icon for workspaces (the page icon read as a single page), `file` for Open files, `folder` for folders. Files and folders use a new `--disk` colour (blue, `text-disk`) instead of the accent, on the trigger, their menu items and the sidebar headings ("Open files", "Documents").
- **Rename:** the "Local files" space is now "Open files", with a hint line under its heading ("Each saves to its own file with Ctrl+S"). Workspaces are local too until the server arrives, so "Local" didn't name the difference.
- **`ActionMenu` items** gained `icon`, `detail` (second line), `group` (heading and hint above the item) and `tone`. `Icon.vue` exports `IconName`.
- **Checked:** web typecheck, `bun test` in `apps/web` (97), and in the preview (dark): the menu with only a workspace, and with a stand-in folder in `mycel:local-folders` (path line, blue check, Remove item). Not checked: the full smoke, light mode by eye, and the desktop app by hand.

### Hideable menu bar on desktop, 2026-12-07

- **Asked for:** less chrome above the document on desktop (window title bar, menu bar and the app header stacked, about 100 px). The header stays: it holds the breadcrumbs, the file badge, the compile status and the view switch. The menu bar can go.
- **How:** View › Hide Menu Bar (Ctrl+M) hides it and remembers that (store meta `menu-bar-hidden`, applied at start in `setup`). Alt alone shows it for one use; choosing an item, a click in the page or Alt again hides it. Ctrl+M or the Mycel menu's "Show menu bar" brings it back for good. Linux and Windows only: macOS's menu bar is the system's. Rust: `menu.rs` `bar` (`menu_bar_show`, `menu_bar_peek`, `menu_bar_end_peek`); web: `composables/useMenuBar.ts`, `useDesktop.menuItem`.
- **Catch:** GTK fires a menu's accelerators only while its bar is drawn (`gtk_widget_real_can_activate_accel` wants the widget drawable; muda hides the `GtkMenuBar` itself). So while the bar is hidden, `useMenuBar` runs Ctrl+N, O, S, Shift+S, W, Q from the page. A key the menu took never reaches the page, so nothing runs twice.
- **Checked:** clippy, web typecheck, `bun test` (97), a release build. Not checked by hand yet: hiding, the remembered state after a restart, Alt peek and the shortcut keys while hidden in the running app.

### .docx paging: space at the top of a page, headers that push the text, 2026-12-06 (branch `feat/import-documents`)
- **Measured, not guessed:** a script printing each line's top (`pdftotext -bbox-layout`) for our PDF and LibreOffice's, page by page. Three gaps added up to the missing page:
  - **Space at the top of a page.** Word keeps a paragraph's space before after a page or section break and at the document's start, and drops it after a natural break (page 5's "1 Introduction" sits 36pt down, page 8's "5 Styles" doesn't). Typst drops a heading's `above` at every page top. The converter now puts `#v(<space before>)` before a heading that follows a break (`Piece::Heading`, `unfold_heading` in `group()`). Typst checked: a strong `#v` survives at the top of a page, and the heading's weak `above` then collapses into it rather than adding.
  - **A lone empty paragraph at the top of a page** is now kept as `#v(..)`: no paragraph spacing stands in for it there. The cover's first line is one; its title moved from 44pt off LibreOffice's position to 12pt (the rest is the title's own 24pt line spacing).
  - **Line spacing around headings.** Word's 1.5 lines also open up the gap above and below a heading's line; the heading rules now add the leading (`36pt + 0.6em` above, `12pt + 0.6em` below). Heading to text and text to heading now match LibreOffice within 0.2pt.
  - **Headers that reach past the top margin.** The body sections' header is two Header-style paragraphs (based on Normal: 1.5 lines, 12pt after) from 1.25cm, so it ends at about 3.5cm, past the 2.7cm margin, and Word starts the text below it. `margin_part` now measures a header or footer part's own paragraphs (line, before, after, or an inline picture's height), and `Page::read` moves the top margin to the header's end (the bottom margin likewise for a footer). A negative margin is exact and doesn't move. Text starts at 98.9pt, LibreOffice's at 99.4pt.
- **Result:** the thesis makes 18 pages, as in LibreOffice, and every page starts at the same heading or figure; pages 7, 11 and 13 break a line or so apart (line wrapping). The LibreOffice fixture now starts with `#v(12pt)`: its Title style's space above, which LibreOffice keeps at the top of page 1.
- **Still different:** the cover title's 24pt line spacing; page 2's title block about 9pt lower (it was 14pt lower before; a `#v` of empty paragraphs and the title's size); the page number in the header sits 12pt higher than LibreOffice's. Converter WASM: 950,106 bytes.

### Core plugins: callouts and an issue/PR card, versioned plugin folders, 2026-12-07

- **Asked for:** core plugins: callouts, a GitHub issue/PR card and a link preview card. Then: lay out `plugins/` the way Typst imports packages, `name/version`.
- **Layout:** `plugins/<name>/<version>/typst.toml`. `plugin-catalog.ts` walks every version folder, checks that the manifest's `name` and `version` match the folders, packs `<name>-<version>.tar.gz` for each, and lists only each plugin's newest in `index.json` (sorted part by part as numbers). Old pages that import `@mycel/github-card:0.1.0` keep compiling; the menu offers 0.2.0.
- **`@mycel/callouts:0.1.0`:** `callout(kind:, title: auto, body)` plus `note`, `tip`, `important`, `warning`, `caution`, each a `#` menu command with a content argument. A breakable block with a tinted fill, a 3pt left rule and a sticky title with a round badge. The badge marks (i, !, check, cross) are drawn with `curve` or set in the text font, because ✓/× glyphs depend on fonts the plain `typst` CLI may lack. No permissions.
- **`@mycel/github-card:0.2.0`:** `issue-card("owner/repo#N", width: 100%)` reads `/repos/{repo}/issues/{n}` (that endpoint serves PRs too): the state pill (Open, Closed, Not planned, Merged, Draft, in GitHub's colours), the title, `#N` and the labels in their own colours, with dark or white text by luminance. A malformed reference fails with a clear message. `repo-card` is unchanged.
- **Link preview: not built.** `request()` goes through the browser's `fetch` (on desktop too), and arbitrary pages don't send CORS headers, so a card that reads a page's `<meta>` tags can't fetch it. Needs a decision: a third-party metadata API with CORS, fetching through Rust on desktop only, or the server broker (Milestone 5).
- **Checked:** clippy clean, `cargo test --workspace` (new `tests/sdk.rs` cases: an issue card renders a merged PR from a stub response, a reference without `#N` is refused, every callout renders with no requests and the manifest lists the five commands), `bun run test`. In the dev app: `#warn` offers "Warning callout · plugin", inserting it renders in the editor and the preview, and the network shows `index.json`, `callouts-0.1.0.tar.gz` and `github-card-0.2.0.tar.gz` (all 200). Not checked: the issue card against the live GitHub API in the app, the smoke test, the desktop app.

### Source editor, part 1: the page as Typst, 2026-12-07

- **Asked for:** a source editor, built as a whole-page mode first; the block editor's source fields move to the same editor after.
- **Shape:** a per-pane toggle, not a fourth view mode, so Split + source + live preview works (`ViewMode` stays edit/split/preview). The header's `</>` button and Ctrl+Alt+S switch the focused pane (`PaneHandle.source`). It applies to block documents (main.typ or a chapter), not to text files, assets or the whole-document stack.
- **The text is the truth while open.** `serialize(parse(text))` is byte-identical for the samples and examples but not for hand-written Typst: spaces collapse, runs of blank lines shrink, and a soft line break joins its paragraph. So the text is never rewritten from the blocks.
  - **Compiling:** `RenderInput.source` carries the typed text; the host compiles it as is (no block spans; block crops and looks are skipped), so diagnostics (UTF-8 byte ranges, converted to UTF-16) and preview clicks land in the text.
  - **To blocks:** 500 ms after typing stops (and on closing) the text is parsed and `applyBlocks` (`src/source/sync.ts`) replaces only the top-level blocks that changed since the last sync, plus changed doc attrs (the template), in one transaction marked `mycel-source`. The change is computed against the blocks as they were at the last sync and rebased onto the current ones (`rebaseBlockEdit`), so an edit made meanwhile in another block survives. Unparseable text leaves the blocks as they were.
  - **From blocks:** an edit made elsewhere (another pane, a template option) is compared with the blocks serialized at the last sync, and the one stretch that changed is applied to the text; where the user's spacing differs from the serialized form, the stretch between the first and last difference is replaced instead.
- **Editor:** CodeMirror 6 (decision record `docs/options/source-editor.md`). Highlighting comes from the engine: `highlightTypst`'s HTML turned into ranges (`src/source/highlight.ts`), applied as decorations 60 ms after typing and mapped through edits meanwhile; the `typ-…` colours are shared with the block editor's source fields. Line numbers, search, bracket matching, lint gutter, undo of its own.
- **Fixed after review (same day):**
  - The editor's block JSON carries default attrs and block ids; the parser's doesn't. Compared raw, every sync saw every block as changed and replaced the whole document. Both sides now go through `comparableBlocks` (the schema's JSON, ids cleared), so typing in one paragraph replaces one block. `planBlocks` is the pure part of `applyBlocks`, tested in `source-sync.test.ts` with the sample (one block, attrs untouched, rebased under a block added elsewhere).
  - A sync could clear doc attrs the source doesn't express (the default template's options live in `defaultTemplateArgs`, outside doc.typ). Attrs are now compared with the parsed base, so only what the typed text changed is set.
  - A sync in flight could land on another page after a switch. `shownGeneration` drops it, with a notice if typed text was lost; leaving the editor (blur) syncs at once, and closing source mode with text that won't parse keeps it open.
  - The header button followed `open` while the pane showed source only for block documents; `PaneSource` exposes what's shown.
- **Importer quirk seen:** `= Introduction <intro> x` imports as a heading labelled `<intro>` plus a paragraph "x" (Typst keeps "x" in the heading, with the label on the text before it). Typed text compiles as written, so only the blocks differ; not fixed.
- **Checked:** `bun run test` in `apps/web` (112, new `source-sync.test.ts` with 15), typecheck, build, `e2e/csp.ts` (new step: opens the source editor under the desktop CSP, waits for styles and highlighting; no violations), `e2e/embed.ts`. In the dev app (incognito): typing in the heading updated the block and the page title; deleting a section deleted its blocks; an unknown function was underlined in the source and listed in the preview; switching back showed the edits as blocks; a preview click put the caret in the clicked word; text typed in a second pane on the same page appeared in the open source. Not checked: the desktop app, Android, the OpenCloud test, long pages.

### Source editor, part 2: the block editor's fields on CodeMirror, 2026-12-07

- **What:** math (block and inline) and raw Typst fields are small CodeMirror editors with the engine's highlighting, the same as source mode's. Text no longer sits transparent over a highlighted copy.
- **Seam:** `packages/editor` has no CodeMirror. `SourceView` asks `SourceFieldHost` for a `SourceField` (`dom`, `value()`, `focus()`, `destroy()`), passing `onInput`, `onKey` and `onBlur`; `textareaField` is the default. The web app passes `codeMirrorFields(engine.highlight)` (`apps/web/src/source/field.ts`).
  - Keys: the field calls `onKey` first (a `Prec.highest` keydown handler), so Escape, Enter (inline), Mod-Enter and Backspace/Delete in an empty field still commit, cancel or remove. Tab inserts two spaces in a block field; Shift+Tab isn't bound, so focus can leave.
  - `stopEvent` now covers everything inside the field (it tested for a textarea). `close`, `remove` and the node view's `destroy` all go through `dropField`, which destroys the CodeMirror view (in a microtask, since it can be inside the view's own key handler).
  - The 300 ms live update (`setNodeMarkup`) keeps the field and its caret: smoke types after it and checks the text.
- **Gotchas:** CodeMirror rewrites its root's `class` (use `editorAttributes`), and its base theme's `display: flex !important` beats the app's layered CSS, so inline fields get `inline-flex !important` from a theme.
- **Smoke (`bun run smoke`):** baseline on `main` and on the branch before the change stopped at the same places (see PROGRESS gotchas: a flaky link-bubble step, "Both panes edit one Y.Doc"). With those two skipped locally the whole run passes (47 steps, through the phone layout and the console-error check), with CodeMirror and, switched by hand to `create: null`, with the textarea fallback. The format-bubble step just before the link one ("Format text" toolbar) failed 3 of 11 runs after the change and none of 5 before; a 300 ms pause hides it and the state captured at a failure never came. Not explained; maybe the same race as the link bubble, maybe made likelier by the field. New: the call field's text and highlighting read from CodeMirror, typing after a live update, the inline field's box (inline-flex, narrow, one line) and a screenshot (`screenshots/inline-math-edit.png`), CodeMirror's drawn caret, a 30-line source scrolling inside its field. Fixed: the Import menu id `files` → `typst`. `e2e/embed.ts` and the OpenCloud `e2e/bundled.ts` now open a math field and wait for its highlighting (they never opened one before).
- **Checked:** `bun run test` (web 113 with a math-mode highlight test), editor package tests and types, vue-tsc, build, `e2e/csp.ts`, `e2e/embed.ts`, the OpenCloud app (types, build, test, no CSP violations). Not checked: Android, the desktop app (WebKitGTK).

## 2026-12-08

### UX review quick wins (`feat/ux-review`)

- **Review:** Fable reviewed a desktop screenshot plus the code. Its top finding: a failed compile still said "Compiled in N ms" (`useEngineClient.ts` `handleRendered`), while the preview silently kept the last good pages. The list of quick wins and larger moves is in PROGRESS.
- **Selection race (found through the smoke test):**
  - **Symptom:** after the empty-line hint landed, the "Format text" bubble step failed 4 of 6 runs. With the hint off it passed 3 of 3.
  - **Trace:** a MutationObserver plus `selectionchange` showed `H2@style` mutations 9 ms after Shift+Home, then the selection collapsing.
  - **Cause:** a compile's heading looks were dispatched before ProseMirror had read the new DOM selection. prosemirror-view 1.44.0 reads it only in `onSelectionChange` (`dist/index.js:2838`). `updateStateInner` → `domSel.sync` (`:5764`) then writes the old selection back.
  - **Why the hint mattered:** it only shifted timing. The race was already behind the link-bubble flake on main.
  - **Fix:** `dispatchMeta` calls `view.domObserver.flush()` first (`:5373`, the same call its own handler makes; not in the typings). After the fix, the smoke test without the pane-sync step passed all 47 steps in 4 of 4 runs.
- **Empty-line hint:** the first version was CSS on the last empty paragraph. Tiptap always keeps an empty paragraph at the end, so the hint showed there with the caret elsewhere. It's now a decoration on the paragraph holding the caret.
- **Not checked by eye:**
  - The one-line comment style and the files-rail changes were checked only by type checks and the smoke test, not in screenshots.
  - Nothing was tried on desktop or Android.


### UX review, larger moves (`feat/ux-review`, second branch of that name)

- **Spec:** the six items came from Fable's review (§1 items 1, 3, 5 and 6, and §3). It asked for:
  - a rail with Contents (the default) and Files tabs, with an unused badge, 224px wide, folding to 36px;
  - a 28px zoom strip per side, with `Blocks | Typst` in the editor's;
  - a 2px `--border` rule 12px left of `.has-render`, with a hover tag;
  - a Follow toggle that sends the top visible block through `cursor` on scroll idle;
  - the commands as a palette.
- **Follow and CSS zoom:** the first version found the top block with `posAtCoords`. With the editor zoomed it answered path `[0]` almost everywhere.
  - Inside the document column (`zoom` on `.document`), `getBoundingClientRect` and `posAtCoords` don't match where things are drawn.
  - It now walks the editor's top-level blocks and measures them with `offsetTop` up to the column, scaled by the column's computed zoom.
  - Checked with the editor at 250% and the preview at 200%: editor scrollTop 1182/1782/2682 put the preview at 0/222/312. The low values are right: that much zoomed front matter (title, abstract) sits above block 0.
- **Loops:** `reveal` (preview click, contents entry, error link) marks the editor's scroll as the app's own (`quietUntil`) until the smooth scroll ends, plus 700 ms. Otherwise a preview click would scroll the editor and the preview would then follow away from the click. Only the newest `align.seq` answer is applied.
- **Order of setup in `PageView`:** `usePreviewJump` now reads `sourceShown` and `shown` through a watch that runs at once, so it is created after them. Before the move, the app failed to mount ("Cannot access 'sourceShown' before initialization").
- **Phones:** the editor zoom stays hidden there (`style.css`, phones pinch). The strips are 44px tall because of the touch-target size.
- **Tests changed:** the smoke steps for contents and files now use `.document-rail`, `.files-list`, `.rail-tab-files`, `.rail-fold` and `.editor-strip`/`.preview-strip .zoom-bar`. `csp.ts` uses `.source-switch`. The OpenCloud `bundled.ts` opens the Files tab before reading the rows.
- **Two panes:** at 1600px with a second pane, each 224px rail left its editor about 280px. Under 520px of editor side (a `ResizeObserver` in `PageView`), the rail now shows folded without touching `mycel:files-rail`; opening it there holds until the side widens again. A single pane in split at 1400px keeps its rail (the editor side is about 572px). Checked in a screenshot, and the smoke test (pane-sync step skipped) still passes.

### Table blocks, 2026-12-08 (`t3/block-editing-missing-features`)

- **Asked for:** tables (and similar calls) should be editable in Blocks mode, not only as Typst source.
- **Rule for import:** a `#table(..)` becomes a `table` block only when serializing the block gives the same table. That means:
  - `columns:` is a count or a literal array;
  - cells are `[..]` or `table.cell(colspan:, rowspan:)[..]` holding paragraphs;
  - the cells fill whole rows;
  - any `table.header(..)` comes first, with cells only.
  - Comments, spreads, `table.hline()`, `x:`/`y:` and trailing `[..]` cells all keep it a function block.
- **Placement:** rows are found by simulating Typst's auto-placement, with rowspans covering the columns below them. A gap Typst would leave means a function block. ProseMirror's tables leave out cells under a rowspan the same way Typst skips them, so the two models line up.
- **Serializer:** the column count comes from the rows. Listed track sizes are padded with `auto` or cut to fit, and rows short of the grid get `[]`. Paragraphs in one cell are split by a blank line; a `\` would be a line break and wouldn't round-trip.
- **Converter:** `crates/convert` still writes the `#table(..)` text, then runs it through `from_typst`, so Word and Markdown tables follow the same rule. A cell holding a list keeps the table raw. Figure wrapping reads either form through `table_source`.
- **Editor:** `table.ts` extends `@tiptap/extension-table` 3.35.2:
  - cells hold `paragraph+`;
  - `columns`/`args` are kept as `data-` JSON, so copy and paste keep them;
  - column resizing is off (Typst sizes columns);
  - the column commands rewrite `columns`.
- **Old tables:** pages keep their stored blocks, so a click on a rendered table function block, or on raw Typst starting with `#table(`, runs the source through `TypstCode`'s `parse` and swaps in the table when it imports as one.
- **Template gate:** ilm fails, and it fails the same with the table import switched off, so that failure isn't caused by this change. charged-ieee passes.

## 2026-12-08: Theming, Catppuccin first (`t3/start-theming`)

- **Asked for:** a full theme system with a Settings dialog, Catppuccin's four flavours first (its style guide for the roles).
- **Shape:** a theme is a full token set in `themes.ts`, applied by `useTheme` as inline custom properties on `<html>` (plus `color-scheme` and `data-theme`). Inline properties beat the `:root` rules, so `style.css` keeps its light/dark defaults untouched for the frame before the script and for `/embed`. No inline script is needed for first paint: `startTheme()` runs in `main.ts` before mount, and the desktop CSP (`script-src 'self'`) stays as it is; `csp.ts` passes.
- **What read the OS directly:** the syntax colours (now theme tokens, overriding the media query) and the rendered-block invert (now `filter: var(--render-filter)`, since `light-dark()` takes only colours).
- **Catppuccin roles:** Base canvas and on-accent, Mantle panels, Surface 1 borders, Text, Subtext 0 for labels (Subtext 1 in Latte), Mauve accent, Red danger, Yellow warn, Blue for files on disk, Maroon inline code; syntax from its code-editor table (Mauve keywords, Green strings, Peach numbers, Blue functions, Overlay 2 comments, Sky operators, Lavender refs, Maroon variables).
- **Latte contrast:** on Base, yellow is 2.3:1, peach 2.6, sky 2.5, green 3.0, blue 4.3. Mixing toward Text to reach 4.5 turned yellow into a brown-grey (`#7b6351`). Lowering OKLCH lightness at the same hue and chroma kept them recognisable (yellow `#935a02`, green `#1f7803`, sky `#056e99`). The dark flavours pass as they are (Frappé's lowest is Overlay 2, for comments, at 4.5 on Base).
- **Checked:** every theme against the opposite OS scheme in headless Chromium: `data-theme`, body background, `color-scheme` and the render filter all follow the theme; no page errors. Screenshots of Mocha over a light OS and of the dialog in Latte and in Match-system mode.
- **Themes moved to files** (asked for: `themes/theme_name.json` or `themes/theme_name/`). Each theme is now `themes/<name>.json` or, for a family, `themes/<family>/<name>.json` (Catppuccin's four flavours, Mycel's light and dark); the id is the path. `theme-files.ts` parses and checks them without Vite, so the test reads the folder itself with `Bun.Glob`; `themes.ts` bundles them with `import.meta.glob`. `render-filter` left the files: it follows `scheme`. Latte's darkened values and their originals moved from code comments to `themes/README.md`.
- **The dev server didn't see new theme files:** `themes/` is outside the app, so a file added while `bun run dev` ran stayed out of the glob even after a browser reload (a cache-busted fetch had it). `watchThemes` in `vite.config.ts` adds the folder to the watcher, invalidates `themes.ts` and reloads the page; checked by adding and removing a probe file (in, then out, without a restart).
- **Dimmed preview pages** (asked for: dim the preview's white background as an option in dark themes). A Settings checkbox, kept with the theme choice (`dimPreview`). `useTheme` sets `--preview-dim` to 0.15 only while the theme is dark; each preview page has an `::after` layer of `rgb(0 0 0 / var(--preview-dim))` with `pointer-events: none`. A layer instead of `filter: brightness()`: a filter on a page-sized SVG can force a re-raster on scroll. Checked in Chromium: under Mocha the layer is `rgba(0,0,0,0.15)` and `elementFromPoint` still lands in the page; under Latte with the option on it is transparent.
- **The dimming is a slider** (asked for). Off to 50% in 5% steps (`previewDim`, a percent; `MAX_PREVIEW_DIM`). 50% stops where black text on the dimmed paper is still 5.3:1 (the test checks it stays at 4.5 or more). An on/off `dimPreview: true` stored by the first version reads as 15%. Checked in Chromium: the old setting showed 15%, three Right arrows made it 30% (layer `rgba(0,0,0,0.3)`, stored 30), Home turned it Off.

## 2026-12-09: Desktop memory blow-up when resizing (AppImage on NVIDIA)

- **Reported:** the desktop app is slower than the web app, and WebKit's memory climbs when a split is dragged repeatedly.
- **Cause, measured:** the AppImage bundles the build host's WebKitGTK (2.52.6, from Ubuntu 24.04). On the NVIDIA driver, its DMA-BUF renderer allocates GPU buffers on every resize. The same editor/preview drag peaked at:
  - AppImage: 7.5 GB of web process memory and +5.6 GB of VRAM, with 1–2.6 GiB/s uploaded to the GPU.
  - The same AppImage with `WEBKIT_DISABLE_DMABUF_RENDERER=1`: 0.96 GB, no VRAM rise.
  - System WebKitGTK 2.54.4 (Arch): 0.91 GB, +0.5 GB.
  - The AppImage's binary inside the GNOME 51 Flatpak runtime (WebKitGTK 2.54.3): 0.83 GB, +1.1 GB.
- **Ruled out:** the page code. Holding preview pages at a fixed width during a drag made it slower and saved nothing; it was reverted.
- **Fix:** `webkit::disable_dmabuf_in_appimage_on_nvidia()` (`src-tauri/src/webkit.rs`), called first in `run()` on Linux. It sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` only when `APPIMAGE` is set and `/sys/module/nvidia` exists, and never over a value the user set. Checked: a launch with `APPIMAGE` set passes the variable to the web process; a plain launch doesn't.
- **The narrower switch didn't help:** `WEBKIT_DMABUF_RENDERER_FORCE_SHM=1` (shared memory, compositing kept) still peaked at 4.0–4.9 GB and filled the VRAM. So the AppImage pays with no GPU compositing on NVIDIA. With the variable set, 2.48–2.52 also crash on `document.startViewTransition()` (WebKit bug 324730): no view transitions while the AppImage ships this WebKit. A README note says how to turn it back on (`=0`).
- **Next:** ship Linux as a Flatpak on the GNOME runtime (current WebKit kept up to date by the runtime, matching NVIDIA GL extension). Not started.

## 2026-12-09: Libraries split into `mycel-core` (`chore/split-core`)

- **Asked for:** splitting the repository: the MIT/Apache libraries in one repository, the AGPL app in another.
- **How the app uses core: a git submodule at `core/`.** The packages export TypeScript source (`main: src/index.ts`), `@mycel/engine`'s WASM is a build output, and engine changes touch both sides almost every session. Registry or git dependencies would need a publish step for every such change; a submodule keeps every path dependency, `include_str!` and Bun workspace link working, with paths unchanged under `core/`.
- **Extraction, to re-run at cut-over** (in a fresh single-branch clone of `main`, never a checkout with worktrees):
  `uvx git-filter-repo --force --path crates/doc-model --path crates/convert --path crates/convert-wasm --path crates/typst-world --path crates/engine-wasm --path packages/editor --path packages/engine --path packages/store --path sdk --path plugins --path examples --path LICENSE-MIT --path LICENSE-APACHE --path clippy.toml`
  Then add core's own files (workspace `Cargo.toml` with the `wasm` profile and lints, `Cargo.lock` copied from the app rather than regenerated, `package.json`, `bun.lock`, CI, docs). `v*` tags stay with the app: they name app releases.
- **Cargo:** core can't be a member of the app's workspace (a crate belongs to the nearest workspace above it), so the app's workspace has `exclude = ["core"]` and path dependencies into `core/crates/`. The app's workspace now only has the Tauri crate; unused workspace dependencies and the `wasm` profile moved out.
- **What crossed the line:** only `typst-world`'s `profile` example, which included the app's default template and checkbox rules at build time. It reads them at run time now, from the app checkout above `core/` or `MYCEL_APP`. `copy-fonts.ts` is split: core copies the engine test fonts, the app copies what it serves.
- **Checked:** see PROGRESS. The engine WASM built from the submodule is byte-for-byte the same size as `main`'s.

## 2026-12-09 — NSH lane R: linked files, page files, library (port/nsh-native)

- **Linked files:** `files.linkPage` (Rust `Pages.linkPage`) makes or finds the page for an opened file; the sidebar's
  open flow now shows files as linked pages. The `links` table seeds the opened files when the workspace opens, so a
  linked page saves, checks and watches after a restart; every save updates the link; a `.mycel` save packs the linked
  page's files. A file changed while closed refills a page without unsaved edits, and is a conflict (save refused until
  forced) for one with edits. The four link calls run off the UI thread.
- **Bug fixed:** `workspace.rs` detected changes by state vector, which a deletion doesn't move: deleted paragraphs and
  deleted pages weren't saved. It compares snapshots now (learning in `.trail/learnings/`).
- **Also native:** `followContent`, `closeFile`, the five page-file calls, `collectAssets` (keeps any key any stored
  document names), `exportBundle`, `fontFaces`, and the library's fonts, plugins, granted hosts and `onLibraryChanged`
  (`ext/library.rs`; `settle.rs` allows granted hosts).
- **Left:** library packages (`libraryPackages`, `addLibraryPackage`, `removeLibraryPackage`, `addLibraryFolder`), the
  package cache, family aliases, then P2. Not tried by hand in the running app.

## 2026-12-09 — NSH lane R: folder projects, import, Save As, font switch (port/nsh-native)

- **Where lane R stands after four passes:** every facade stub in `apps/nsh-spike/src/native/` is real Rust
  (`grep -c 'otNative("' src/native/*.ts` is 0 outside the tests). The passes did P0 and P1 (compile, regions,
  crops, templates, plugins), linked files and page files, fonts, the library and its packages (kept on disk),
  family aliases, links and backlinks, conflicts (keep mine / load theirs), HTML export, the workspaces registry,
  reveal and rename, and this pass's P2.
- **Folder projects:** `ext/project.rs` (module `Projects`) ports main's `project.rs`. Rust reads only folders the
  user picked this run or added to the sidebar (`folders.json` in the data folder; the old TS `Storage` list is no
  longer read). Linking a `.typ` page notes the files it took (`link_files`), so a save can tell an outside change
  from Mycel's own; saving an open `.typ` page writes its other files beside it and asks before overwriting one
  changed on disk. Lock order: the project's write lock is never taken while the workspace's lock is held
  (`link_page` holds the workspace lock and then takes `files::WRITES`, so a shared lock would deadlock).
- **Import:** `mycel-convert` is a path dependency of `mycel-native` (core unchanged). `Files.importDialog` reads
  `.docx`, Markdown, `.typ` and `.mycel`, takes along the files beside the document that it refers to, and converts
  again with `present` when some are missing (they become alt text and a note), as main's `contentsOf`.
  `Pages.import` makes the page. File > Import… is wired; folder import and drops are not.
- **Copy into workspace** copies the linked page's Yjs state into a new page (after the editor's pending edits are
  written), so blocks, template and files come along unchanged.
- **Save As / export to folder:** Save As on a shown page links it to the new file (a workspace page leaves for Open
  files after a confirm); `Files.saveAs` with no `from` now takes the workspace page's files. Export to folder writes
  `<name>/main.typ` and the files, never over a folder that has one.
- **Fonts after a switch:** Typst can't unload a font (`MycelWorld` has `add_font` only), so switching away from a
  workspace whose library had fonts starts every engine afresh under its id, before the new library's fonts arrive.
  The engines lose what they were given; the next open and compile give it back.
- **Checked:** `cargo clippy --all-targets -D warnings` clean; `nsh-vue check`; `nsh-vue test` 471 passed, 3 skipped
  (Rust and TSX). Nothing in this pass was tried by hand in the running app.

## 2026-12-09 — NSH port: all lanes merged, paused (port/nsh)

- Merged the window-wiring lane (`port/nsh-library`: New from template, pane titles, rails' `pageId`, `.zip` export)
  and lane B4 (`port/nsh-editor`: "Mycel's own look", problem messages under ordinary blocks, doc attrs written
  apart from the blocks like main's DocAttrsSync).
- B4 found that nothing ever wrote a page's `attrs` map, so template changes made in the editor were never saved.
  The TS side is done; the Rust half is the stub `workspace.writePageAttrs` (`NATIVE_TODO.md`).
- Alt+F10 is left: on Linux nsh's pressable buttons can't take keyboard focus, so Toolbar's arrows don't work.
- nsh decorations can't draw after a block; problem messages are drawn in the content layer with space reserved.
- `nsh-vue check` clean; `nsh-vue test` 579: 576 passed, 3 skipped. PARITY: 134 done, 78 partial, 62 open.

## 2026-12-10 — NSH port: final sweep, nsh 0.9, rename to apps/desktop-nsh (port/nsh)

- Merged the last lanes: template options reach the preview (`preview::main_of` with `defaultArgs`), the contents
  rail's side as a setting (left by default), typing in a second pane on the same page, a failed read of the pages
  shown in the tree, and dark-mode crops (transparent paper, ink inverted in dark).
- Moved to nsh 0.9.0. It builds ext crates in another folder, so `include_dir` paths to `core/plugins` broke; the
  crate now builds on `nsh-core` 0.9.0, and an empty font store sets `cfg(mycel_no_font_store)` so clippy stays clean.
  0.9 windows came out 1 px narrower, which put the editor side at 519 against the 520 fold rule; the window tests
  now open at 1400 wide and the narrow test compares against `NARROW_SIDE`.
- `screenshots.test.tsx` fails on 0.9: the app lays out 390pt wide inside a 1280 window. Not the KWin script, not
  `setViewport`. The smoke harness's real-window steps still pass. The dark crop fix was checked in the dev app
  instead (Lenovo screen capture).
- Renamed `apps/nsh-spike` to `apps/desktop-nsh` (workflows, README, PARITY, NATIVE_TODO, `parity.rs`, learnings).
  Older DEVLOG entries keep the old name.
- `nsh-vue test` 777: 708 passed, 0 failed, 69 skipped. PARITY: 186 done, 80 partial, 4 open.

## 2026-12-09: Zotero in "Add a source" (`feat/zotero`)

- **Asked for:** Zotero integration. Chosen: the web API, as a third tab in "Add a source".
- **The API allows browser requests:** checked that a preflight from another origin gets `Access-Control-Allow-Origin: *`, with `Zotero-API-Key` among the allowed headers. So no proxy is needed and the desktop app works the same, since its CSP allows `https:`.
- **`include=data,bibtex`** returns each item's BibTeX with its JSON. That saves translating Zotero's item types to BibTeX ourselves. Zotero writes `month = aug` (a macro); `formatBibtex` turns it into `{8}`, which Typst reads.
- **Filtering:** `itemType=-attachment` works. A repeated `itemType` answers 400, and `-attachment || note` doesn't clearly exclude both, so notes are filtered in the app. `Total-Results` counts what was filtered out, so the picker only says "showing the first N" instead of "N of M".
- **Smoke step:** `@` queries must match nothing on the test page (the page already cites a Knuth book, and "compiling" matched the added work's title). End in the last paragraph can land before a trailing citation, so the step counts `@hopper1952` instead of matching the text around it.
- **The local Zotero app** (asked for next). Zotero 7+ serves the web API's shape at `localhost:23119/api/` (user `0`, no key for reads), but `server.js` cancels any request whose user agent starts with `Mozilla/` or that has an `Origin` header, unless it sends `Zotero-Allowed-Request`. That custom header would need a CORS preflight, and Zotero sends no CORS headers. So browsers are out, and the desktop shell makes the request (`zotero_local_get`, a raw HTTP GET over `TcpStream`, because Zotero answers HTTP/1.0 and closes the connection). Checked against Zotero 10.0.8: with the setting off it answers 403 "Local API is not enabled"; with it on, items come with `meta`, `bibtex` and `Total-Results` as on zotero.org. Its BibTeX includes `file = {PDF:/home/…}` and `annote` (the user's notes), which are dropped before anything reaches the page.
- **"Add a source…" first, and Ctrl/⌘+Alt+R** (asked for). Putting it first would have made Enter after `@smi` open the dialog instead of citing the match, so the item heads the menu while the first match is highlighted (chosen over "first and highlighted"). `triggerMenuPlugin` takes an optional `first(items)` for the highlight when the query changes. The key: Ctrl/⌘+Alt+C was taken (code block), so the choice was Ctrl/⌘+Alt+R ("reference"), free in Mycel and the browsers. The smoke's references step now checks the highlighted option, not the first.
- **Every added source is cited** (asked for): "Add a source" used to cite only when exactly one key came back; now each key is inserted at the caret, one after another.
- **Blocks clipped on the left** (reported with the SAMK template): not the citation work. `editor_regions` took the editor's text area from `page.column`, the bounds of everything drawn, and the template's cover background bleeds 30pt past the page edges. The margins came out negative, the editor's relayout drew content at negative x, outside the page SVG, and each block's crop lost its left strip. A first guess (inline code splitting a paragraph's lines) was tested and ruled out. The text area now comes from items with a source range (the document's own content), clamped to the page; the cover is drawn by the template, so it has none in the document file.

## 2026-12-10 — NSH app replaces the Tauri desktop app; Mycel 0.1.0 (port/nsh, PR #24)

- **Asked for:** replace the Tauri desktop app with the NSH app ("no one is using mycel yet"), Linux first.
- **Id and data:** `nsh.json` id is now `dev.getmycel.mycel`, the Tauri app's, so it opens the same
  `mycel.sqlite`. The first-run seed from Tauri's database is gone (`Store::open` takes no seed).
- **Renamed** `apps/desktop-nsh` to `apps/desktop` with `git mv`. The first rename had dropped the screenshots:
  the root `.gitignore` ignores `screenshots/` and they had been force-added; restored with `git add -f`.
- **nsh-vue 0.1.4 and outDir:** compiled `.vue` files go to `.nsh-vue/out/`; imports use `#components`. Nine
  compiled `.tsx` files had been tracked by mistake and were untracked first.
- **Fixes from trying the app:** the `@`, `/` and `[[` menus scroll inside a 10-row popup and keep the highlight
  in view (`OptionList.vue`, test in `menus.test.tsx`). A window restored maximized laid its content out at
  1280x800: NSH 0.9's Linux host skips `resize()` when the saved size equals the maximized one
  (`nsh-platform-linux-0.9.0/src/window.rs`); `windowPlacement.ts` rewrites the saved size before mount.
  `screenshots.test.tsx` was 390pt wide because it opened the window without a size; it passes now.
- **Release:** `nsh-release.yml` became `release.yml` (`v*` tags, drafts, Linux only; macOS and Windows `if:
  false`); `desktop-release.yml` (Tauri) deleted; old releases and tags deleted on both remotes. New update key
  (the old secret was lost). v0.1.0 tagged on 73e9ddc and published: the manifest job failed because
  `bundles/*.zip` stays literal with no Windows build; `latest.json` was made locally and uploaded, and the
  workflow now uses `nullglob` (abc7414). Checked: `releases/latest/download/latest.json` and the AppImage
  answer 200.
- **Site:** getmycel.dev offers Linux only; the button and `/download/*` (302 in `worker.ts`) go to the
  release page. Deployed (account in `CLOUDFLARE_ACCOUNT_ID`; wrangler asks when two accounts are signed in).
- **README:** NSH described, a "Get it" section, and the Tauri AppImage's WebKit DMA-BUF note dropped: the
  NSH binary links only the system's GTK 4 and bundles no WebKit.
- **CI:** the NSH job took 27 minutes on its first, cold run (the crate path changed with the rename); it now
  has `timeout-minutes: 45`.
- `nsh-vue test` 779: 710 passed, 0 failed, 69 skipped; clippy clean.

## 2026-12-10 — Worktrees share core through a symlink, one session on core at a time

- `bun run core:link` now makes `core/` a symlink to the one `mycel-core` clone (it used to make a git
  worktree of it per app worktree). Git refuses a symlink at a submodule path ("expected submodule path
  'core' not to be a symbolic link") until `core` is marked skip-worktree; then status is clean and
  `git add -A` keeps the gitlink. `git update-index --cacheinfo` drops that flag, so `core:pin` sets it
  again. A `reset --hard` (and a merge that moves the pointer) puts an empty `core/` back: run
  `core:link` again. Checked: `git worktree remove --force` deletes the link, never the clone's files;
  `bun install` links `@mycel/*` into the clone.
- Since every worktree now sees one core checkout, `core:claim` / `core:release` keep a claim in the
  clone's git dir (`mycel-app-claim.json`); a claim whose worktree is gone counts as free.

## 2026-12-11: The Tauri shell is gone

- Removed `apps/desktop-mobile` (the Tauri 2 shell, kept only for an unreleased Android build), the
  root Cargo workspace it was the only member of, `scripts/updater-manifest.ts` (Tauri's update feed)
  and `apps/web/e2e/csp.ts` (it tested the web build under `tauri.conf.json`'s CSP). Android will be
  the NSH app's `android` target.
- Kept: the `.mycel` MIME type and the thumbnailer, now `apps/desktop/linux/` (the thumbnailer runs
  `Mycel --thumbnail`). `nsh package` can't ship them, so packagers install them; the AUR packages do.
- CI's "Rust (clippy + tests)" job (a required check) now runs clippy on
  `apps/desktop/ext/mycel-native`; its cargo tests run in the NSH job (`nsh-vue test`).
- Not yet: `apps/web` still has its Tauri code paths (`desktop.ts`, `native-host.ts`,
  `native-store.ts`, `@tauri-apps/api`), all dead now. They go when the web apps move to their own
  repository.

## 2026-12-11: The web app moved to getmycel/mycel-web

- `apps/web`, `apps/web-host` and `integrations/opencloud` moved to `getmycel/mycel-web`, made with
  `git filter-repo` from `45f9fce` so their history came along (260 commits). `themes/` is in both
  repositories for now.
- This repository is now the desktop app (and the landing page). CI lost the Web job and the
  app.getmycel.dev deploy; the Bun workspace is `apps/*` alone (core's packages were only for the
  web app), and Dependabot now watches the root `bun.lock`.
- The font store moved from `apps/web/public/fonts/store` to `fonts/store/` at the root
  (`scripts/font-store.ts`, `ext/mycel-native/build.rs`, `fontstore.rs`, the CI and release caches).
  `scripts/copy-fonts.ts` (Typst's fonts for the web app) went with the web app.

## 2026-12-11: No Bun here; plugins and themes in repositories of their own

- **Why:** the desktop app is Rust and nsh; Bun was left only for the core submodule's workspace,
  the font store script, the landing page and the shared-clone script. Plugins and themes were
  used by both apps but lived in core and in each app.
- **Core:** cargo git dependencies (`mycel-world`, `mycel-doc-model`, `mycel-convert`) at
  core's `main` (`ad39b52`). Cargo checks out the whole repository, so `include_str!` paths
  outside a crate (the SDK in `sdk/`) still work; the one thing that didn't was the app's own
  `include_dir!` over `core/plugins`. A first try moved that embed into `mycel-world` behind a
  feature (mycel-core#2, closed); the plugins became their own repository instead.
- **getmycel/mycel-plugins** (MIT/Apache, v0.1.0, history from core's `plugins/`): a crate with
  `specs()` and `files()` (from `plugins.rs`) and a test that each `typst.toml` matches its
  folders, and a `package.json` for the web app. Core keeps test copies in `examples/plugins/`
  (mycel-core#3).
- **getmycel/mycel-themes** (MIT, v0.1.0, history from mycel-web's `themes/`): the files,
  `index.ts` with `THEME_FILES`, and a Bun test (listed, colours, 4.5:1). nsh takes it as a
  `github` dependency like nsh-vue: a repo with an `nsh.json` that names its exports, resolved
  by tag (`nsh.lock` records the commit). JSON imports inside it bundle fine.
- **Gotcha:** both new repos were made with `git filter-repo` from local clones, which carried
  the source repos' tags; mycel-themes had the app's `v0.1.0`. Delete stale tags before tagging.
- **Fonts:** `scripts/fonts.sh` replaces `font-store.ts`; the list (`fonts/files.txt`, 117 paths)
  and `fonts/index.json` were generated once from the old script, index byte-identical. The magic
  check (`od -tx1 -N4`) keeps HTML bot pages out, as before. Deleting one file and corrupting
  another, a rerun fetched those two and the store matched the old one file for file.
- **Gate:** with `bun`, `bunx`, `node`, `npm` and `npx` shadowed by failing stubs on PATH:
  `nsh-vue check`, clippy, `nsh-vue test` and `nsh-vue package --target linux --format deb`
  all passed, none of the stubs was called. `nsh-vue test`: 708 passed, 0 failed, 69 skipped
  (3m 33s). The deb holds the same 127 files as the 0.1.0 deb built from source for the AUR, the
  plugins' sources are in the binary and the themes in `bundle.nshc`.
- **Web side** (mycel-web `chore/shared-repos`): `vue-tsc`, the theme tests (22) and a build
  whose `dist/plugins/index.json` lists `@mycel/callouts:0.1.0` and `@mycel/github-card:0.2.0`, as
  before.

## 2026-12-11: Preview and editor fixes

- **Preview scroll:** the editor's `@scroll` (NSH reports each frame) now sets the offset; the
  measured offset is used only until the first report. The top-level blocks are cached until a
  document change, since the places are asked for every frame.
- **Needless compiles:** PreviewPane's compile watch returned a new array on every re-render;
  it now returns early when every value is `Object.is`-equal. That exposed a second bug: a
  labelled figure opened as raw Typst and closed with Escape compiled the same, so nothing
  recompiled and it never got its render back. `BlockLook.typst` (the block's Typst, by UTF-8
  byte span) lets `SourceAtom.vue` match the call's look.
- **Appendix crops clipped** with the Contents rail open: the one-column relayout's page rule
  doesn't reach template parts drawn outside the body (Laurea's appendices), so those pages kept
  their width but were cut as if body-wide. The engine now returns each laid-out page's size
  (`PageImage.size`, from the SVG `view_box`). It first had no effect: the layout path has no
  document (size 0), and then `native/engine.ts` dropped `size`. Checked with a probe of the
  real Laurea template.
- **Pixelated crops:** density is `RENDER_PT × zoom × pixelRatio` (at least 3.2 px/pt), with
  pages capped at 4000 px. Every page is drawn for the widest one, so none is stretched.
- **Preview jump on clicking a block:** a node selection has no `head`, so `head ?? 0` sent the
  jump to the document's start; `resolve(head).start` at a top-level node gives the same.
  `selection.ts`'s `selectionRange` covers text, node and all selections; the caret, menus,
  paste, links and the block handle use it.
- **Templates (subagent):** the editor's table cells default `colspan`/`rowspan` to 1 and Tiptap
  links keep `target`/`rel`/`class`. Both read back as a change, so SAMK pages opened read-only.
  A new engine now gets today's date before its first compile (`datetime.today()` defaults).
  An imported template page takes the template's `title` when it is made.
- **Core** (`3e2036c`, branch `jump-skip-outline`): a jump from the cursor skips the
  table-of-contents copies of a heading's span.
- **Gotcha:** don't run `cargo fmt` in `ext/mycel-native`; the crate isn't rustfmt-formatted and
  it rewrote 17 files.
- **Gotcha:** splitting a file into commits with `git apply --cached --unidiff-zero` misplaced
  pure insertions. Building each version with `patch` from the base worked.
- **Checks:** clippy clean, `nsh-vue check`, `nsh-vue test` 729 passed, 0 failed, 69 skipped.
  Under load, an unrelated UI test (`fileViews` `.bib`, panes Contents numbers) sometimes fails,
  a different one each run.

## 2026-12-11 — Template patterns from the Typst 0.15 manual (branch `template-patterns`, core branch `template-patterns`)

- **What:** plan items A12 and A14–A17 (`docs/template-compat-plan.md`), plus a bodyless `#link("https://..")` as a link mark and `#cite(<key>)` as a reference chip.
  - **Templates the page defines** (`#let conf(..) = {..}` then `#show: conf.with(..)`, Typst's tutorial): a header with an empty `package`; the `#let` stays in the preamble and no import is written. The options form reads the signature with core's new `defined_functions` (syntax only: names, kinds, default source, `///` docs), desktop `Typst.definedFunctions`.
  - **Rules** write `#divider()` (0.15), unless read as `#line(length: 100%)` (`form: "line"`).
  - **`#heading(..)[..]`** is a heading with `args`; **`#quote(..)[..]`** with arguments is a blockquote with `args` (and `inline` for a one-line body). A bare `#quote[..]` stays a call.
  - **`#counter(heading).update(0)`** stays raw Typst (it was a function block named `counter(heading).update`).
- **Gotcha:** NSH's editor holds `args: []` on a blockquote that has none (where Tiptap keeps `null`), so the serializer treats empty `args` as "Mycel's own quote" (`#quote(block: true)`).
- **Sweep** (`~/dev/mycel-template-sweep/a12-rust.jsonl`, 941 templates): identical 821 → 824, headers 812 → 817, function blocks 5,662 → 5,524. No regressions; tudelft-thesis-novanext's new 0.1.1 starter doesn't settle even before import.
- **Gotcha:** the sweep's `templates` binary reached 8.3 GB on touying-ambrosia and the kernel's OOM killer took the agent session with it, twice. Run sweeps in a capped scope: `systemd-run --user --scope -p MemoryMax=6G -p MemorySwapMax=0 target/release/examples/templates --all --json ..`. touying-ambrosia's line was copied from the Dec 6 run (it fails the same way).
- **Checks:** core clippy clean, `cargo test --workspace`, editor `bun test` 186 passed (fixtures regenerated); desktop clippy clean, `nsh-vue check`, `nsh-vue test` 734 passed, 0 failed, 69 skipped.
- **Left:** A13 (document metadata fields, a title block), the figure, grid, footnote and term-list nodes.

## 2026-12-11 — Document metadata from the template header (A13, branch `template-patterns`)

- **What:** the header's `#set document(title: .., author: ..)` is no longer an opaque preamble line.
  - **Core:** the importer lifts the first such line out of the setup into `Template.document` (`DocumentSet`: its arguments, its index `at` in the preamble, `multiline`). The serializer writes it back before the preamble line at `at`, so the `.typ` round-trips unchanged. It takes only a plain rule: one `set document(..)` with no `if` and no trailing content.
  - **Desktop:** the front matter lists the document's arguments as a "Document" group next to the template's options; an edit goes through `saveDocument` → `templateWithDocument`. A page with no template `title` is named after the document's title (a content block or a plain string).
- **Title block:** `#title()` and a one-line `#title[..]` are a `title` node (core `kind::TITLE`, both editors). Empty, it writes `#title()`; the desktop editor draws the document's title over it in the content layer (dimmed, `documentTitles` in `Editor.vue`), and the heading looks give titles the template's look (`styles.nodes.title`). The web editor marks an empty one `is-document-title` with `data-document-title`; its CSS is the web app's. Slash and Turn-into menus have "Title" after Heading 3.
- **Sweep** (`~/dev/mycel-template-sweep/a13-rust.jsonl`): the same 824 identical and 817 headers as a12, no regressions. Eight starters' `#title()` or `#title[..]` are title blocks now (agregyst, examora, ezexam, ..); six gain a function block from a bare `#quote[..]`, which stays a call since the quote fix. The run was killed by its 6G cap four times as memory built up over templates (hei-synd-report alone passes), and resumed each time.
- **Gotcha:** in an `nsh/test` test, `app.type("id:editor", ..)` types into the first input inside the editor, which is a front-matter field when the page has a template: press the keys with `app.keyboard.press` instead.
- **Checks:** core clippy, `cargo test --workspace`, editor `bun test` 188 (kitchen sink has a `#title[..]` now); desktop clippy clean, `nsh-vue check`, `nsh-vue test` 738 passed, 0 failed, 69 skipped.

## 2026-12-11 — Editor look dropped; Follow while the Typst source shows (branch `template-patterns`)

- **Editor look:** the workspace setting "Like the template" / "Mycel's own look" is gone from the desktop app for now, at the maintainer's call. The editor always uses its own heading font, size and colour; the template's heading numbers stay (`headingLook.ts`, `headingNumbers.ts`). Removed: `editorLook.ts`, `documentFonts.ts` (it only loaded the template's heading fonts), the heading and title text styles, the dialog's choice, the fixture's "own look" button. The stored `editorLook` in workspace settings (Rust, `native/workspace.ts`, the store) is kept, unused, so bringing the look back needs no migration.
- **Why:** with the template's Aptos at 16 px on a 125% display, the content layer's heading numbers lost a row of pixels at the top. `GSK_RENDERER=cairo` drew them whole, so it is GTK's GPU renderer: NSH says GSK bounds a text node by its unhinted ink and draws it hinted, about a pixel beyond (`nsh-platform-linux-0.9.0/src/view.rs:569`). A digits-only node has nothing taller to make room. An invisible tall glyph can't help: NSH starts a new text node at each colour change (`text.rs:2440`). The number in Mycel's own look hasn't been checked for the same cut.
- **Follow and the outline:** while the Typst source shows, the block editor stays mounted under it, hidden (`SourcePane.vue`), and still reports scrolls and places. Follow moved the preview by them (it flashed to another page on each switch) and the outline marked the last heading. Now `jump.ts` doesn't follow while `sourceOpen`, and after the source closes waits `QUIET` for the editor to find its place before lining up (`sourceClosed`); the rail doesn't read the current heading meanwhile (`rail.ts` `hidden`).
- **Checks:** `nsh-vue check`; `nsh-vue test` 734 passed, 0 failed, 69 skipped.

## 2026-12-12 — The preview no longer flashes to the caret while scrolling (branch `fix-caret-follow-decorations`)

- **Symptom:** with Follow on, about 70–120 ms after scrolling stopped, the preview showed the caret's place (here the Introduction, while the editor was at 3.1) for a few frames, then went back. Measured from a screen recording frame by frame: the editor scrolled smoothly, and the preview's jumps always landed on the same place, whatever the editor's offset, so the scroll mapping (`previewOffset`) wasn't the cause.
- **Cause:** NSH's `setDecorations` dispatches a transaction with the document and the selection unchanged (`nsh-base-0.9.0/src/rich_editor/js/mod.rs:1012`). The bridge's `onCaretMove` counted every transaction without a doc change as a caret move, and heading-number decorations are set as headings scroll into view (`headingNumbers.ts`). `jump.ts` then ran `showCaret` 200 ms later; the next scroll read pulled the preview back.
- **Fix:** `onCaretMove` fires only when the selection (type, anchor, head) differs from the last transaction's (`editor/bridge.ts`, `selectionKey`). Test: "setting decorations isn't a caret move, even after an edit moved the caret". Tried by hand: no more flashes.
- **Builds:** sccache had a 0% Rust hit rate across worktrees: nsh sets `CARGO_TARGET_DIR` per worktree and sccache hashes every `CARGO_*` variable. A rustc wrapper that drops it (AGENTS.md, "One heavy build at a time") took a fresh worktree's `nsh-vue test` from 299 s to 126 s (708 hits, 0 misses). Copying the main checkout's `target/` instead was ruled out: ext4 has no reflinks, so it would be an 18 GB copy.

## 2026-12-12 — A Word-made report through the .docx import (core branch `fix/docx-word-report`, not merged)

- **Tried on:** a group report written in Microsoft Word 365 on a university's "long document" template (not in the repo: it has the students' names). It is the first `.docx` from Word itself, checked against Word's own PDF of it with the `convert` example. Before: it compiled, 27 pages; the body text sat flush left, the language was Finnish, one screenshot was sideways, and the header text was missing.
- **Fixed in core** (`crates/convert`, 18 new unit tests from hand-written XML):
  - **Body indent:** the body text style's left indent (`Normalind`, 4.6 cm) becomes `first-line-indent` (`all: true`) plus a `hanging-indent` of the same amount on every paragraph in `template.typ`. Typst has no left indent for paragraphs. Tables, lists and enums reset it. A paragraph of another indent sets its own in its wrapper. Plain paragraphs record their indent while being read and compare it with the body style's once the whole body is known (`settle_indent`).
  - **Watch out:** a single line in a `#block[..]` isn't a Typst paragraph, so it doesn't get the indent. A wrapper that sets anything keeps the indent in its `set par`, and that makes the line a paragraph. Pictures aren't paragraphs: a captionless picture in an indented paragraph gets a `#pad`, and its `%` width is taken from the width beside the indent. A figure takes the caption style's indent (`show figure.where(kind: image): pad`).
  - **Line height:** Word lays a line out at `usWinAscent + usWinDescent` (plus `hhea.lineGap`) over `unitsPerEm`. Typst's `"ascender"` edge is the typographic ascender, a fifth of a line shorter for Trebuchet MS (11.8 pt against Word's 13.9 pt). Known fonts (Trebuchet, Calibri/Carlito, Arial/Liberation Sans, Times/Liberation Serif, read from the font files) now set `top-edge`/`bottom-edge` in em, with leading from that height. Other fonts keep the old 1.2 em.
  - **Spacing:** a paragraph's own space before or after is now `#block(above: .., below: ..)`, because Typst lets a block's spacing beat paragraph spacing. Before, it was dropped when the wrapper held one paragraph, which pulled Word's `vlan` / `name` line pairs apart. A lone empty paragraph under such a block is kept as `#v`, since paragraph spacing no longer stands in for it.
  - **Language and hyphenation:** `lang`/`region` come from the language most of the text's runs set (en-GB here), else Normal's. `w:autoHyphenation` turns on `hyphenate: true`.
  - **Rotation:** `a:xfrm rot` becomes `#rotate(..deg, reflow: true)[#image(.., width: <cm>)]`.
  - **Header and footer text:** a part with words is no longer left out. `margin_lines` makes each paragraph a `block` as tall as Word's line, and places each piece at the tab stop before it. The stops are the style chain's, base first, with clears applied, then the paragraph's own; a right or centre stop ends or centres the piece there, and a `ptab` goes to the margin's right or centre. `PAGE` and `NUMPAGES` become `counter(page).display()` and `.final().first()` in place of Word's stale results; other fields show theirs. The header's pictures are placed over the lines, as Word floats the logo. The report's "Report · course · authors · date · 12 (27)" header matched Word's PDF to the pixel.
- **Result:** 27 pages. Pages 3–5 start on the same line as Word's; 7 of 25 page starts match. In between it runs up to half a page ahead (Word's table cells take the paragraph style's 12 pt after) and comes back in line by page 24.
- **Cost:** that page now has 61 `#block` wrappers, up from 22, because every paragraph with its own spacing is a function block.
- **Other fixtures:** pandoc's output is unchanged. LibreOffice's template changes only in its text edges and `hyphenate: true`, which it sets. The university thesis template that earlier matched LibreOffice page for page wasn't re-run, so its paging is unverified.
- **Left:** tabs in the middle of a body paragraph (still a space); table cell spacing and the header row's look; the `tblInd` that pulls a table into the margin; captions without Word's separator ("Figure 2 Diagram" comes out as "Figure 2: Diagram"). Not tried through the app's File ▸ Import yet.
- **Checks:** core `cargo clippy --workspace --all-targets -D warnings` clean, `cargo test --workspace` all passing (convert 65 unit + 15 fixture, 18 of them new).

## 2026-12-12 — Word tables, tabs, figures and the thesis re-check (core branch `fix/docx-word-report`)

- **Thesis template re-checked** (the university template that matched LibreOffice page for page): the branch lays out all 18 pages the same as `main`. The only template change is `lang: "en"`, from its English text.
- **Tables** (`docx/tables.rs`): a Word table now brings over:
  - its grid's column widths (shares of the text width for a `pct`-wide table);
  - `inset` from its cell margins: the cells' own when they all agree, else the table's, the style chain's, then Word's 0.19 cm. Half a line's leading goes above and below, since Word lays out a cell's single line at the paragraph's line spacing;
  - `align` from `vAlign` and the paragraphs' `jc`: whole table, or by row (`(x, y) => if y == 0 { center + horizon } else { horizon }`);
  - a `#set text(size: ..)` when every run sets one size;
  - `#pad(left: ..)` for `tblInd` (under 1 mm is ignored: LibreOffice nudges every table by 0.05 cm), and `#align(center)` for `jc`.
  - The table stays a table block inside its wrapper. The report's VLAN table now matches Word's PDF (9 pt, widths, offset into the margin, row heights within a few points). Typst can't take Word's `trHeight` as a minimum row height, so single-line rows are about 2.5 pt short.
- **Figures** are now a `figure` function block around the picture or table, so a captioned table opens as a table instead of source. The caption keeps Word's separator: `figure.caption(separator: [ ])` for "Figure 2 Diagram". It's left out when the separator is ": ".
- **Tabs in a line:** they become `#tab(<stops>)`, defined in `template.typ` and imported beside `template` only when used. It measures where it stands (`here().position()`), then fills up to the next stop from the margin or the next default stop (`defaultTabStop`), never past the right margin. A line whose stops are all right-aligned gets `#h(1fr)`. Tabs at the end of a paragraph are dropped. **Watch out:** without the margin cap and the trailing drop, Typst's layout didn't converge: a tab pushed the line past the margin, it wrapped, the tab shrank, and round again. The thesis abstract's "Abstract", "Insert year" and "Number of pages" now sit where LibreOffice puts them.
- **A paragraph mark bigger than its text** (the cover title's 24 pt mark under 11 pt placeholder text) makes the line taller. 80 % of the extra goes above. It goes in `#block(inset: ..)`, because a block's `above` is weak spacing that a `#v` before it swallows. Centred and padded paragraphs get it in a `#block` around them. Their own space above and below stays out, as before: the cover matched LibreOffice without it, and adding Word's after+before put the next line 15 pt low. Cover against LibreOffice: title from 12.4 pt high to 0.1 pt; the name line from 18.5 to 2.9 pt high; the year from 25.3 to 9.7 pt high.
- **Also fixed:** a wrapper with only `above`/`below` no longer writes an empty `#set par()`.
- **Word report:** 27 pages; 8 of 25 page starts match (7 before). The rest of the drift is the space around headings, which is bigger in Word (for example before "7 Security Design"), not tables.
- **Left:** `NUMPAGES` in the body still shows Word's stale count (the thesis abstract's "8" for 18); header and footer fields already count. Heading spacing in the Word report. Footnotes. Not tried through File ▸ Import yet.
- **Checks:** core workspace clippy clean and all tests passing (convert 79 unit + 15 fixture, 14 new).

## 2026-12-12 — Sync prerequisites in the desktop app (branch `sync-prereqs`, uncommitted)

The client data-model fixes `docs/options/collaboration-sync.md` lists before any sync code ("Prerequisites", with M5's amendments), checked against the NSH app's Rust (`ext/mycel-native`). The doc's file paths are the old Tauri app's.

- **Schema version** (`schema.rs`): one constant, `SCHEMA_VERSION = 1`, for the protocol's `Hello` and snapshots later. Each page and the index record the versions that wrote them in a `schema` map, one key per version (`"1": true`), so two writers stamping different versions both stay and the version never goes down (a single value would be last-writer-wins). `workspace::save` stamps every document it writes and refuses one a newer Mycel wrote; the entry points check first (`writable_page`, `change_page`, `change_index`, `refill`, `make_page`), and `Pages.check` reports a newer page as the reason it stays read-only. Unknown nodes and attributes: Rust's read and write keep them (`mycel_doc_model::Node` is untyped), and `Pages.check` already kept the editor off any page it can't give back unchanged. **Found:** core's `to_typst` refuses a node type it doesn't know, so such a page doesn't open at all here (refused, not damaged).
- **Index entries** are a map per page (`tree::set_fields` writes only the fields that change), so a move, a rename, a star and an edit's touch on two devices all stay; tests merge two replicas. Reading repairs what concurrent moves leave (`tree::repair_parents`): a parent that is gone reads as the top, and in a parent cycle the smallest id goes to the top, the same on every device, without writing. Old plain-object entries still read, and become maps on their first change. `pageLinks` moved to the device (`page_links` table); `assetRefs` (nothing read it) is dropped.
- **Device permissions** (`device.rs`, table `device_grants`): installed plugins (each grants its manifest's hosts) and allowed hosts are per workspace on this device; `granted_hosts` reads only those, so nothing in the shared index grants a host. A linked file's path lives only in the `links` table (it always did; the index's `file` copy is gone), and the tree reads "open file" from there (`Opened::files`).
- **Document names** (`names.rs`): `ws/<workspace id>/index` and `ws/<workspace id>/page/<page id>`, with `%` and `/` escaped so one id's names never start another's. The id is opaque. `WorkspaceEntry.prefix` is gone from the API (the TS sidebar keys its expanded folders by workspace id now).
- **Writing a whole text file** (`write_page_file`) changes the `Y.Text` in place (`replace_text`, lib0's `simpleDiffString`) instead of swapping the `sources` entry, and a chapter kept as blocks (the web app's conversion) gets its blocks updated from the text instead of becoming a `Y.Text`. The NSH app never converts on open: `ChapterView.vue` reads the text and edits it as text.
- **Asset sizes:** a page's `files` entry is `{ key, size }` (`AssetRef`); bare keys from before still read.
- **Migration** (`upgrade.rs`), once per workspace and device (`meta` row `workspace-schema:<id>`), before the workspace opens or is erased: rename the documents (the registry's `prefix`; the first workspace's empty one), make index entries maps and move their `file` paths to `links`, move `plugins`/`allowedHosts`/`pageLinks` to the device tables and drop `assetRefs`, give `files` entries their sizes, stamp everything. Each step can rerun after a crash. Moving grants happens only then: a plugin an older Mycel writes into the index later is never taken in (tested). A document a newer Mycel wrote is left alone. Tested on data shaped as main's store writes it (plain-object entries, a `file` path, grants, `pageLinks`, `assetRefs`, a bare asset key), with and without a prefix, and a database from before workspaces.
- **Watch out:** a new workspace's `createdAt` is now after every existing one, since the first workspace no longer sorts first by its empty prefix alone.
- **Not done:** M5's storage change (`entries`/`snapshots`, device keys). Core's `packages/store` (the web app's) still writes the old layout; it needs the same changes before the web app and this app share a workspace.
- **Checks:** `cargo clippy --all-targets -D warnings` clean; `cargo test` 220 passed (16 new in `workspace.rs`, 9 in `upgrade.rs`, 4 `schema.rs`, 3 `names.rs`, 2 `device.rs`, others in `store.rs`, `links.rs`, `library.rs`, `workspaces.rs`); `nsh-vue check` clean; `nsh-vue test` see PROGRESS.

## 2026-12-12 — Desktop sync (branch `desktop-sync`)

The open workspace syncs through a self-hosted `mycel-server` over core's mesh protocol (`mycel-sync`: signed entries chained per author and document; `mycel-sync-client`: the WebSocket connection). Decided with the user: a workspace id is a hash of its creator's key and a random nonce (core #10), only devices the server's admin allowed (`mycel-server allow-device`) create workspaces (server #4), and an open page another device changed is reopened when the user is idle. Live merging comes later.

- **Device and config** (`ext/sync.rs`): each install makes a device key once (`meta` `sync-device-key`). A workspace syncs when `meta` `sync:<workspace id>` holds its config: the server, the sync workspace id, the nonce when this device made it, and the server's key once it proved one (trust on first use, then pinned).
- **Document ids:** a document's `DocId` is a SHA-256 of its name inside the workspace (`index`, `page/<id>`), so devices whose local workspace ids differ still agree. An entry for a page the index doesn't name yet waits (`applied = 0`) and is tried again whenever the index changes.
- **Writes:** `Store::append` calls `sync::record`. For a synced workspace's document, the update is signed as this device's next entry, stored, then written to `doc_updates`, then marked applied, then sent if connected. Entries are the truth; `doc_updates` follows, and a Yjs update applied twice changes nothing, so a crash between the steps is mended on the next open (`apply_unapplied`).
- **Catch-up:** Yjs needs every update of a device, in order. Writes made while sync isn't attached (for example the schema stamp when a workspace opens, before `attach`) would leave a hole, so every attach compares each document with what its entries hold and records the difference as one entry (`catch_up`). Turning sync on is the same step with an empty log.
- **Arrivals** (`workspace::apply_remote`): the index's updates go into the open index in memory and its listeners are told. A page's go only to the store: the open editor goes on from what it shows, its edits merge as concurrent ones, and `Sync.on("page")` tells the UI, which reopens the page after `RELOAD_IDLE` (2 s) without typing (`pages.ts`).
- **Connection:** a thread with its own tokio runtime connects, syncs, and reconnects with backoff from 1 s to 60 s. A refusal (not allowed, not a member, another server's key) shows as `refused` with the reason.
- **Locks:** `Opened`, then the sync store, then a connection. The connection thread never holds the sync store while it takes `Opened`. The sync store has a connection of its own, and both connections wait 5 s on a busy database.
- **Tests:** `sync_store.rs` (survives a reopen, tracks applied entries, refuses gaps), `sync.rs` (catch-up records once; another device's entries reach the documents, the page waiting for the index). An end-to-end test runs two devices through a real `mycel-server` binary when `MYCEL_SERVER_BIN` names one (the server's repository is private, so CI skips it): offline edits, a live edit, and the server key pinned all pass. `pages.test.ts` covers the idle reopen.
- **Not done:** assets (`assets` table) don't sync, so images and fonts are missing on the other device. No snapshots are made, so the log only grows. Library fonts aren't reloaded when another device changes them. Joining is only offered in workspace settings.

## 2026-12-12 — .docx footnotes, text boxes and page counts (core PR #7, branch `feat/docx-footnotes`)

- Core PR #6 (Word report, tables, tabs, figures) was merged before anyone tried it through the app's File ▸ Import, against "merge once it has been tried by hand". The app's pin hasn't moved; try it by hand before moving it.
- **Footnotes and endnotes** become `#footnote[..]` at their reference (endnotes too: Typst has none), an inline raw node in the paragraph that opens and saves unchanged. Notes are read from their own parts with those parts' relationships, like a table cell. The template sizes them from "footnote text" when the document has any. Checked on a pandoc-made `.docx` with two notes, one of two paragraphs.
- **Text boxes:** their text follows the paragraph they're anchored in, as a `#block` framed when the shape has a line. No longer left out.
- **`PAGE`/`NUMPAGES`/`SECTIONPAGES` in the body** count: the thesis abstract says 18 pages, not Word's stale 8.
- **Tried and dropped:** keeping every lone empty paragraph as `#v`, to give the Word report Word's bigger gaps before some headings (an empty paragraph holding a tab sits before "7 Security Design"). The report went to 28 pages and its appendix fell a page behind, because the empty lines between screenshots took space too. The rule stays: a lone empty paragraph is dropped unless it starts a page or follows a block that sets its space below.
- **Checks:** core workspace clippy clean, all tests passing (convert 85 unit + 15 fixture). Thesis and report page as before.

## 2026-12-13 — Assets sync (branch `blob-sync`)

Images and fonts now reach the other device. Core #11 adds blobs to the protocol (version 2): `BlobHave`, `BlobWant` and `BlobPart` (1 MiB parts, blobs up to 64 MiB), with a `BlobId` that is the SHA-256 of the bytes, which is also the app's asset key. Server #5 keeps every blob a member offers in the workspace's file and offers each new one to the other connections.

- **Store** (`ext/sync_store.rs`): `SyncStore` is the `BlobStore`, over the app's `assets` table: a blob's id in hex is the asset key, so the assets every workspace on the device shares are the blobs.
- **Which assets** (`ext/sync_assets.rs`): a connection keeps, for each document of the workspace, the asset keys it holds (`workspace::asset_keys_of`, the same scan erasing a workspace uses). Only documents marked changed are read again: all of them when a connection starts, the one `record` wrote, and those `apply_remote` placed.
- **Exchange** (`ext/sync.rs`): every `ASSET_SCAN` (2 s) the connection reads the changed documents, offers the server the assets they use that this device holds (each once per connection), and asks for the ones it lacks. When the server offers one (another device uploaded it), it's asked for if a document uses it. When one arrives, the pages using it go to the `page` listeners, so an open page shows it after the idle reopen.
- **Asking too early:** a device that gets a page before its image was uploaded asks, the server skips it, and the server's offer once the upload lands makes it ask again.
- **Tests:** core: wire round trips and limits, transfers in parts, empty blobs, bytes that don't match, parts out of order, parts nobody asked for. Server: an e2e test where Bob asks before the upload and gets only the blob he needs, and a later device gets one at once. App: `sync_store.rs` (assets are blobs and back), `sync_assets.rs` (uses follow the changed documents), and the `MYCEL_SERVER_BIN` end-to-end test now also checks that the page's image reaches device B.
- **Not done:** blobs no document uses any more stay on the server and the devices (no collection). Library fonts that arrive aren't loaded until the workspace opens again. Blobs over 64 MiB don't sync, and nothing tells the user.

## 2026-12-14 — Library refresh (branch `library-refresh`)

Fonts and packages another device adds now show up without reopening the workspace.

- **When:** `workspace::apply_remote` calls `library::reload` after placing an index update, still holding `Opened` (the same order `change_device` takes `LOADED` in). A failed reload is logged: the updates are stored already. On `BlobsReceived`, if the index uses a received blob (`Assets::used_by`), the library reloads through `with_open`, checking the open workspace is the synced one. That covers a font whose bytes arrive after its index entry.
- **Order:** `reload` adds new fonts to the engines on a thread of its own, then tells the `Library.on("change")` listeners, so a compile that follows finds them. Fonts already loaded aren't read from the store again, as every index update reloads. A font without bytes is logged at info: expected while it syncs.
- **Recompiling:** nothing compiled again after a font arrived, from sync or added here: the preview compiled only on a source change, so the missing-fonts notice stayed until the next edit. `PreviewPane` now watches `libraryContents()` (font keys and package specs, joined, so a refresh's new arrays don't count) and flushes the compile when the last one had something unresolved. Typst picks the font up: `FontStore::push` changes the `LazyHash<FontBook>` through `DerefMut`, which resets its hash.
- **Tests:** `sync_assets.rs` (`used_by` answers for the named document only), `sync.rs` (a font's entry arrives first and isn't loaded; its bytes arrive and it is). 232 Rust tests, `nsh-vue test` 787 passed.
- **Watch out:** `rustfmt` on `library.rs` or `workspace.rs` reformats the whole file (they aren't rustfmt-clean); edit by hand.

## 2026-12-14 — No page open (branch `no-page-open`)

Deleting the open page left the starter document ("Welcome to Mycel", not a page) on screen, which looked like the delete hadn't happened. Now the first pane says "No page open", with a New page button.

- **When:** only once the window has shown a page (`hadPage`), with no file opened on its own and no edited starter. A fresh workspace still opens on the starter, so first run and the tests that start from it are unchanged.
- **Switching pages:** `pages.open` closes the old page before the new one loads, so the window showed the starter for a moment, and an unmounted `SourcePane` would lose its Blocks | Typst switch. `usePages` now has a reactive `loading`: while a page opens, the pane's editor is blank but mounted, and the preview keeps the last page. The message shows only once nothing is loading.
- **With no page:** Save, Save As and Export are off (`ExportTarget.shows`), the window is titled "Mycel", and the header and file notices for the starter are hidden.
- **Deleted elsewhere:** a page another device deleted reached the sidebar but not the window, since sync refreshes the list without `removed`. The first pane now lets its page go when the page drops out of a list that read cleanly. The second pane's own page still doesn't.
- **Tests:** smoke step "deleting the only page leaves no page open" (real window only), `pages.test.ts` (`loading`), `dialogs.test.tsx` (no document: Export off). Headless: 790 passed. Smoke: 37 passed, 3 failed, the same three, with the same messages, as on `main` (crops, plugins, math editing). "page list works" fails at its rename on `main` too (the field isn't cleared, giving "Renamed pageFirst").
- **Not done:** relaunching after "No page open" shows the starter again, as does a device that just joined a workspace with pages.

## 2026-12-18 — No page open at launch (branch `launch-no-page`)

A workspace with pages now opens on "No page open" (or on the page the last launch left), not on the starter. Only an empty workspace opens on the starter, which most headless tests start from.

- **What decides it:** the first pane is for a page once it has shown one, or once the workspace has a page (`kind === "page"`). That second half also covers a device that just joined: when sync brings the pages, an untouched starter gives way to "No page open".
- **No flash at launch:** until the page list is read (`store.listed`, set by the first `refresh`, failed or not) and the panes' remembered pages are (`startPanes`, now one shared read for every caller), the first pane is blank. Headless, the stood-in list answers at once, so no test can see that gap; it needs a real data folder.
- **A bug it exposed:** the rail, the file view and the zoom bar took the pane's preview session for their life without holding it. "No page open" unmounts the preview pane, whose release disposed the session; the preview made a new one when it came back, and the rail kept the dead one (a `.bib`'s entry count stopped following). They now hold it too. #34's delete-then-New page path had the same bug.
- **Tests:** `windowWiring.test.tsx` (a workspace with pages opens on No page open with nothing to save; the remembered page opens again), `shortcuts.test.tsx` (its stand-in has a page, so Ctrl+S and Ctrl+Shift+S do nothing at launch; the starter's save dialogs moved to a test with an empty workspace). Headless, on nsh 0.9.0 (the pinned version): 793 passed, 0 failed.
- **nsh 0.10.0:** a local nsh 0.10.0 broke the block menu (the arrows move the highlight, but Enter still takes the first row: picking Typst code made a Heading 1) and `panes.test.tsx` "two panes on one page…" (two writes for one edit), on `main`'s code too. Mycel stays on 0.9.0 (CI, release and preview builds pin it); moving to 0.10 is its own piece of work.

## 2026-12-18 — Join in the switcher (branch `join-in-switcher`)

"Turn on sync" and "Join" sat in one form in workspace settings, sharing the server field, though Join doesn't touch the open workspace: it makes a new one. Join moved to the switcher.

- **Switcher:** "Join a synced workspace…" under "New workspace…" opens `JoinWorkspaceDialog.vue`: server, workspace id, its name here, and the admin's `mycel-server add-member <id> <device key>` filled in, with Copy command. Errors stay in the dialog.
- **Switching:** Rust's `Sync.join` opens the new workspace, but the store wasn't told, so the window and sidebar kept the old workspace's pages. `store.joinWorkspace` lets the open page go first and reads the workspaces, folders and pages again afterwards, as `switchTo` does (`backend.joinWorkspace`; `memory.ts` stands it in, with `joined` pages and `joinError`).
- **Settings:** the sync section only turns sync on or off. Off: one line on what syncing does, the server, and the admin's `mycel-server allow-device <device key>` with Copy command. On: "Id to join from another device" with Copy id and a pointer to the switcher's entry.
- **Tests:** `workspace.test.tsx` "Join a synced workspace… in the switcher…" (settings have no join; the dialog's command; joining switches to the new workspace with its pages). Headless on nsh 0.9.0: 791 passed, 0 failed. Not tried against a real server.

## 2026-12-18 — nsh 0.10.1 and nsh-vue 0.2.0 (branch `nsh-0.10`)

The app moves from nsh 0.9.0 and nsh-vue 0.1.4 to nsh 0.10.1 and nsh-vue 0.2.0 (tag `v0.2.0`, commit e541e37). Pinned in `nsh.json` and `nsh.lock`, `nsh-core = "0.10.1"` in `ext/mycel-native` (Cargo.lock: only `nsh-core` and `nsh-macros` changed), `NSH_VERSION`/`NSH_VUE_TAG` in `ci.yml` and `release.yml`, and `apps/desktop/README.md`.

- **The block menu** (the 0.10.0 bug: picking Typst code made a Heading 1): `Editor.vue` rebuilt the menu's options on every highlight change, and nsh 0.10 drops a keyed list's rows when it is replaced by equal ones ("a kept row is gone"). The options now follow the items alone (`slashItems`); an arrow changes only `active`.
- **`menus.test.tsx` "a long block menu…":** the plugins' blocks join the list a moment after it opens, so ArrowUp could wrap to the end of the 14 built-in rows before the 21-row list arrived. The test waits for a plugin row first, and finds the last row by its label instead of expecting Image.
- **`panes.test.tsx` "two panes on one page…":** under 0.10 `app.type("QZX")` reaches the editor as two changes ("Q", then "ZX"), so two writes. The echo guard (`pane/sync.ts`) was fine: each echo from the other pane was dropped. The test types one character per pane.
- **Tests:** clippy clean; headless on nsh 0.10.1: 794 passed, 0 failed, 70 skipped. Not tried in a real window yet. New debug-only warnings: "a signal was written in an effect" (28) and "…in a component body" (32).

## 2026-12-18 — nsh-vue 0.2.0's fallthrough attributes (branch `vue-attrs`, on `nsh-0.10`)

- **Fallthrough:** 14 components that only passed `testID` on to their root element (Button, IconButton, ListRow, Chip, Switch, Dialog, CodeEditor, SourceField, CommandMenu, EmptyState, InlineInput, MediaCard, OptionList, Strip) no longer declare it: nsh-vue 0.2.0 gives what a parent passes and the component doesn't declare to its root. Components that put `testID` on an inner element (TextField, Select, Slider, ActionMenu, ContentField, FieldEdit) or build their children's ids from it (Tabs, Segmented, RadioList, NavRow) keep the prop.
- **Key modifier:** the files list's Delete key is `@key-down.delete`, which takes Backspace too, as Vue's does (a confirm dialog still asks). No test: the test API can't focus a row.
- **Looked at and left:** `readonly` (the state modules already export only getters and setters), `<Teleport>` for the toasts (the same `Overlay`, with one more view), `defineStore` (stores are module singletons; ours is made per window from a backend, so fixtures can hand in their own), the router (no stack of pages) and `App.vue` (`App.tsx` awaits at the top level).
- **Tests:** headless on nsh 0.10.1: 794 passed, 0 failed. A fresh worktree's first run failed three tests on time; they passed when run again.

## 2026-12-18 — The editor's bubbles grow in (branch `vue-motion`, on `nsh-0.10`)

nsh-vue 0.2.0's `<Transition>` plays NSH's motions. The block menu, the format bubble and the link bubble were the only popups that appeared at once: they now grow in as the other menus do, with `POPUP_ENTER` (`src/ui/motion.ts`: `POPUP_MOTION`'s entrance as a `MotionSpec`, `slow`, ease-out, from 0.97 and 4pt above). One wrapper `View` in `Editor.vue`'s `#bubbleMenu` takes the motion, so going from the format bubble to the link bubble swaps at once. A bubble leaves at once: by then its content is gone (the menu's items go with the query), so a leave motion would shrink an empty box. DESIGN.md's block editor inventory has the row.

- **The rest of the inventory stays as it was:** DESIGN.md gives each instant change its reason (notices are news, editors swap at once so typing isn't held back), and toasts, menus, tooltips and dialogs already move.
- **Error boundaries (`onErrorCaptured`), looked at and left:** without one, a throw in a listener, a binding or a child's setup is logged and only that part is missing; with one, the guarded subtree is replaced, so one press handler's throw would swap a pane's editor for the fallback. A throw after an `await` is caught by neither.
- **Tests:** headless on nsh 0.10.1: 794 passed, 0 failed. Real window (`--target linux smoke.test.tsx`): all but "math editing works", which fails the same way on `main` with nsh 0.9.0 (`Area $pi r^2x^2$`: the typed `x^2` lands inside the math), and one run of "page list works", which passed on two reruns.

## 2026-12-19 — App.vue as the entry (branch `app-vue`)

`App.tsx` is gone: `App.vue` is the window around `Workspace.vue`, and nsh-vue compiles it to `App.tsx` (NSH's entry, now git-ignored), ending with `mount(App)`. The `vue-attrs` entry left App.vue because `App.tsx` awaits `fixKeptPlacement` at the top level before mounting; a plain `<script>` block is the compiled module's own code, kept above the mount nsh-vue appends, so the theme and the placement fix still run first. Tests open `./App.tsx` as before.

- **Tests:** headless on nsh 0.10.1: 794 passed, 0 failed, 70 skipped. Not tried in a real window.

## 2026-12-19 — Logic out of Workspace.vue (branch `workspace-logic`)

The window's script held the state behind its panes as well as their wiring. Four composables in plain `.ts` take that state; `Workspace.vue`'s script went from 311 to 236 lines, and what stays is the wiring between the store, the pages, the linked files and the panes.

- **`src/pages/noPage.ts`** (`useNoPage`): whether the first pane is blank, says "No page open", or shows the starter.
- **`src/pane/secondPane.ts`** (`useSecondPane`): the second pane's own page or mirror, whether it takes edits, where its edits go, and which page its rail lists.
- **`src/pane/paneFiles.ts`** (`usePaneFiles`): each pane's Files tab; a read that a newer one overtook is dropped.
- **`src/files/saveCommands.ts`** (`useSaveCommands`): Save, Save As and Export to folder, and when the header's Save button is off.
- **Checked:** the compiled template differs only where destructured names read as `__unref(x)` instead of `x.value`. Effects are made in the same order as before.
- **Tests:** new `noPage.test.ts` (4) and `paneFiles.test.ts` (2): composables with `watch` run in plain `.test.ts` files, outside a component. Headless on nsh 0.10.1: 800 passed, 0 failed, 70 skipped. Not tried in a real window.

## 2026-12-21 — nsh-vue 0.4.1 (branch `nsh-vue-0.4`)

nsh-vue goes from 0.2.0 to 0.4.1. 0.4.0 alone failed `nsh-vue check` with `TS2503: Cannot find namespace '__props'` in three templates: once type-only imports stopped counting as bindings, `run(id as CommandId)` compiled to `id as __props.CommandId`. That is fixed in nsh-vue 0.4.1 (Snoozyman/nsh-vue#1), which also takes `:key` outside `v-for` and narrows `v-if="name"`.

- **`:key`:** the eight one-item `v-for`s that remade an editor or a file view on a new key are `:key` on the element; it compiles to the same `<Each>` over one key.
- **Narrowing:** reads under `v-if="x"` lose their `x?.` and fallbacks (FontsPanel, PluginsPanel, TemplatesPanel, AssetFileView, SourceAtom, Workspace). SyncSection's `v-if="status?.enabled"` is `v-if="synced"`, a computed of the status while enabled, undoing e3bdf1d's `?.`s.
- **Tests:** headless on nsh 0.10.1: `nsh-vue check` clean; `nsh-vue test` 800 passed, 0 failed, 70 skipped. Not tried in a real window.
