# Native TODO: what `mycel-native` must add behind `src/native/`

Every facade function that throws or rejects with `NotNative("<module>.<fn>")` is listed here once, with the Rust
`#[native_module("mycel-native")]` item that fills it and the main code it ports. Paths: `tauri/` =
`apps/desktop-mobile/src-tauri/src/`, `web/` = `apps/web/src/`, `store/` = `core/packages/store/src/`,
`engine/` = `core/packages/engine/src/`, `ext/` = `apps/nsh-spike/ext/mycel-native/src/`.

How to land one:

1. Add the Rust function to the module named (an existing `#[module]` or a new one registered in `ext/lib.rs`
   `native()`), with a `///` doc and a test.
2. Replace the stub body in `src/native/<module>.ts` with the call; **the TS signature stays** (UI lanes code against
   it). Where the generated type differs (an enum Rust can't express as `JsObject`, a string for a union), map it in
   the facade, as `files.ts` does for `DiskState`.
3. Remove the entry here; `grep -c 'otNative("' src/native/*.ts` should fall by one.

Conventions: `async fn` for anything touching disk, network or Typst (it becomes a Promise and never throws); `sys:
System` where the module already takes it for the app's data folder or a dialog; bytes are `Vec<u8>`; a listener is a
`Callback<T>` and returns `Stop`; errors are `Result<_, String>` with a message for people. Pages and crops are PNG
`data:` URIs drawn by `ext/pages.rs` at the pixel width the caller passes, never SVG.

## P0: what the first UI lanes block on

The preview/editor lane needs jumps, sizes and highlighting; the sidebar lane needs page CRUD and change events.

| Facade stub | Rust to add | Ports |
| --- | --- | --- |
| `engine.compileDetails` | `Typst::details(engine_id: u32) -> Result<CompileDetails, String>` (async; of the last compile): `page_sizes: Vec<PageSize>` (`{ width: f64, height: f64 }` pt), `page_keys`, `files_read` (relative, `/doc.typ` left out), `includes` (reading order through `#include`s), `unresolved`, `millis`. Folding these into `Compiled` instead is fine; the facade then reads them there. | `web/engine-host.ts` "rendered" (711–775), `web/utils/includes.ts` `includeOrder`; sizes: `typst_layout::Page::frame.size()` (typst-layout 0.15.1 `document.rs` 83, `Frame::size`) |
| `engine.serialize` | `Typst::serialize(blocks: String) -> Result<Serialized, String>` (`Serialized { source, spans: Vec<BlockSpan> }`, `BlockSpan { path: Vec<u32>, id: Option<String>, start: u32, end: u32 }`), `editor_doc::from_editor` first, as `to_typst` | `tauri/engine.rs` `engine_blocks_to_typst` (424); `mycel_doc_model::to_typst` spans |
| `engine.jumpFromClick` | `Typst::jump_from_click(engine_id: u32, page: u32, x: f64, y: f64) -> Result<Option<Jump>, String>` (async). `Jump` is a union: return `JsonValue` shaped as main's `Jump`, or a flat struct `{ kind, file?, offset?, url?, page?, x?, y? }` the facade maps | `tauri/engine.rs` `engine_jump_from_click` (256) → `Engine::jump_from_click` |
| `engine.jumpFromCursor` | `Typst::jump_from_cursor(engine_id: u32, path: String, offset: u32) -> Result<Vec<PagePoint>, String>` (async) | `tauri/engine.rs` `engine_jump_from_cursor` (267) |
| `engine.highlight` | `Typst::highlight(source: String, math: bool) -> Vec<HighlightSpan>` (`{ start, end, tag }`; **UTF-16 offsets** of `source`, tag = `typst_syntax::Tag::css_class()` without `typ-`, from `typst_syntax::highlight(&LinkedNode)` (typst-syntax 0.15.1 `highlight.rs` 111, 142)) | `tauri/engine.rs` `engine_highlight` (445), which returns HTML; here tokens, as NSH has no HTML |
| `engine.closeEngine` | `Typst::close(engine_id: u32)` (drops it from `ENGINES`, and `pages.rs`'s drawn-page cache for that id) | `tauri/engine.rs` `engine_close` |
| `workspace.createPage` | `Pages::create(title: String, parent_id: Option<String>, kind: String, sys: System) -> Result<String, String>`; order after the last sibling | `store/index.ts` `Workspace.create` / `createFolder` (525, 537) |
| `workspace.renamePage` | `Pages::rename(id: String, title: String, sys: System) -> Result<(), String>`; sets `titleSource = "manual"` | `store/index.ts` `Workspace.rename` (579) |
| `workspace.movePage` | `Pages::move_to(id: String, parent_id: Option<String>, before_id: Option<String>, sys: System) -> Result<bool, String>`; fractional order, refuses moving into itself | `store/index.ts` `Workspace.move` (546) |
| `workspace.setStarred` | `Pages::set_starred(id: String, starred: bool, sys: System) -> Result<(), String>` | `store/index.ts` `Workspace.setStarred` (573) |
| `workspace.deletePage` | `Pages::delete(id: String, sys: System) -> Result<(), String>` (async): the page, its descendants, their Yjs docs (`store_doc_remove`) | `store/index.ts` `Workspace.remove` (614); `tauri/store.rs` `store_doc_remove` |
| `workspace.followContent` | `Pages::follow_content(id: String, auto_title: Option<String>, sys) -> Result<(), String>`; sets `titleSource = "auto"` and the title from the first heading (or `auto_title`) | `store/index.ts` `Workspace.followContent`; `web/composables/useWorkspaceActions.ts` `renameNode` |
| `files.linkPage` | `Files::link_page(path: String, sys) -> Result<String, String>` (async): the page whose `file` is `path`, made with the file's blocks when there is none; stays out of the tree (lane A, with lane R's `link_get`/`link_find`/`link_opened`: a page's link is its `PageMeta.file`) | `tauri/files.rs` links; `web/composables/useDesktop.ts` `openFile` |
| `workspace.onPagesChanged` | `Pages::on(event: String /* "change" */, listener: Callback<()>, sys: System) -> Stop`; fires after any index write (ours or, later, another app's) | `store/index.ts` `Workspace.observe` (389) |
| `files.saveBytesDialog` | `Files::save_bytes(name: String, data: Vec<u8>, sys: System) -> Result<Option<String>, String>` (async, system save dialog) | `tauri/files.rs` `file_save_bytes` (887) |
| `files.exportBundle` | `Files::bundle(source: String, title: String, from: Option<String>, engine_id: u32, sys) -> Result<Vec<u8>, String>` (async): the bytes `bundle.rs` writes for Save As `.mycel`, without a file or a link (Export `.mycel` saves them with `saveBytesDialog`) | `web/utils/exportBundle`; `ext/bundle.rs` |
| `engine.exportPdf` | `Typst::pdf(engine_id: u32) -> Result<Vec<u8>, String>` (async; last successful document) | `tauri/engine.rs` `engine_pdf` (352) |

Also missing behind `Typst.compile` (no facade change): set today's date before each compile (`engine_set_today`),
and the `page.json` context main sets (`engine_set_context`, `web/engine-host.ts` 161).

`PageInfo` lacks `titleSource` and `createdAt`, so `workspace.PageMeta` has them optional; add both to
`ext/workspace.rs` `PageInfo` (and `kind` stays a string the facade checks).

## P1: rendered blocks, templates, plugins, the library, page files

| Facade stub | Rust to add | Ports |
| --- | --- | --- |
| `engine.regions` | `Typst::regions(engine_id: u32, path: String, ranges: Vec<Vec<u32>>, pad: f64) -> Result<Vec<Vec<PageRect>>, String>` (each range `[start, end]`) | `tauri/engine.rs` `engine_regions` (280) |
| `engine.editorRegions` | `Typst::editor_regions(engine_id, path, ranges, pad, width: u32) -> Result<EditorRegions, String>`; `pages` as `{ page, image }` PNGs `width` px wide | `tauri/engine.rs` `engine_editor_regions` (291) |
| `engine.layoutRegions` | `Typst::layout_regions(engine_id, main: String, path: String, source: String, ranges, pad, width) -> Result<EditorRegions, String>` | `tauri/engine.rs` `engine_layout_regions` (406) |
| `engine.renderSnippet` | `Typst::render_snippet(engine_id, main, path, source, start: u32, end: u32, pad: f64, width: u32) -> Result<Vec<SnippetPage>, String>` (`{ image, size, rects }`) | `tauri/engine.rs` `engine_render_snippet` (391) |
| `engine.texts` | `Typst::texts(engine_id, path: String, ranges) -> Result<Vec<RangeText>, String>` | `tauri/engine.rs` `engine_texts` (302) |
| `engine.packageFunctions` | `Typst::package_functions(engine_id: u32, spec: String) -> Result<Vec<FunctionInfo>, String>`; settles the package's fetch first (`settle.rs`) | `tauri/engine.rs` `engine_package_functions` (312); `engine/index.ts` `MycelEngine.packageFunctions` |
| `engine.usedPackages` | `Typst::used_packages(engine_id: u32) -> Result<Vec<String>, String>` | `tauri/engine.rs` `engine_used_packages` (361) |
| `engine.templateStarter` | `Typst::template_starter(spec: String, entrypoint: Option<String>) -> Result<TemplateStarter, String>` (scratch engine; files as `{ path, data: Vec<u8> }`) | `tauri/engine.rs` `engine_template_starter` (324); `engine/index.ts` `templateStarter` |
| `engine.templateFile` | `Typst::template_file(spec: String, path: String) -> Result<Option<Vec<u8>>, String>` | `tauri/engine.rs` `engine_template_file` (337) |
| `engine.pluginManifest` | `Typst::plugin_manifest(spec: String) -> Result<PluginManifest, String>`; built-in `@mycel/…` from `plugins.rs`, others fetched | `tauri/engine.rs` `engine_plugin_manifest` (435) |
| `engine.builtinPlugins` | `Typst::builtin_plugins() -> Result<Vec<PluginManifest>, String>`; the newest version of each in `plugins::specs()` | `web/engine-host.ts` `bundledPlugins` + "builtinPlugins" message |
| `library.installedPlugins` | new `#[module] Library` in `ext/library.rs`, state in the workspace index (`ext/workspace.rs`): `Library::plugins(sys) -> Result<Vec<InstalledPlugin>, String>` | `store/index.ts` `Workspace.plugins` (471) |
| `library.installPlugin` | `Library::install_plugin(manifest: PluginManifest, sys) -> Result<InstalledPlugin, String>`; its hosts join `settle.rs`'s allowed set | `store/index.ts` `installPlugin` (476); `web/composables/usePlugins.ts` |
| `library.removePlugin` | `Library::remove_plugin(spec: String, sys) -> Result<(), String>` | `store/index.ts` `removePlugin` (483) |
| `library.allowedHosts` | `Library::allowed_hosts(sys) -> Result<Vec<String>, String>` | `store/index.ts` `allowedHosts` (488) |
| `library.allowHost` | `Library::allow_host(host: String, sys) -> Result<(), String>`; `settle::allowed_hosts` reads it | `store/index.ts` `allowHost` (493); `engine/index.ts` `withHostAllowlist` |
| `library.forgetHost` | `Library::forget_host(host: String, sys) -> Result<(), String>` | `store/index.ts` `forgetHost` (498) |
| `library.libraryPackages` | `Library::packages(sys) -> Result<Vec<LibraryPackage>, String>` (thumbnail as PNG `data:` URI) | `store/index.ts` `Workspace.packages` (433) |
| `library.addLibraryPackage` | `Library::add_package(file_name: String, data: Vec<u8>, sys) -> Result<LibraryPackage, String>` (async; zip or tar.gz → tar.gz asset; every engine gets it as `@local/…`) | `web/composables/useLibrary.ts`, `web/utils/packages.ts` `planPackage`/`tarGz`; `tauri/engine.rs` `engine_add_package_archive` |
| `library.removeLibraryPackage` | `Library::remove_package(spec: String, sys) -> Result<(), String>` | `store/index.ts` `removePackage` (447) |
| `library.addLibraryFolder` | `Library::add_folder(sys) -> Result<Option<LibraryPackage>, String>` (async): the system folder dialog (`sys`), then packs the folder (needs a `typst.toml`; skips what `planPackage` skips) as `add_package` packs an archive. `None` when cancelled. The UI (`src/library/TemplatesPanel.vue`) has "Upload folder…" because `Picker.pickFiles` can pick files only. | `web/composables/useLibrary.ts` `uploadPackage` (folder entries), `web/utils/packages.ts` `planPackage` |
| `library.libraryFonts` | `Library::fonts(sys) -> Result<Vec<LibraryFont>, String>` (with its families) | `store/index.ts` `Workspace.fonts` (452) |
| `library.addLibraryFont` | `Library::add_font(file_name: String, data: Vec<u8>, sys) -> Result<LibraryFont, String>` (async; asset + every engine's `add_font`) | `web/composables/useLibrary.ts`; `tauri/engine.rs` `engine_add_font`, `engine_alias_family` |
| `library.removeLibraryFont` | `Library::remove_font(key: String, sys) -> Result<(), String>` | `store/index.ts` `removeFont` (466) |
| `library.onLibraryChanged` | `Library::on(event: String, listener: Callback<()>, sys) -> Stop` | `store/index.ts` `observeLibrary` / `observePermissions` (503, 514) |
| `engine.fontFaces` | `Typst::font_faces(family: String) -> Result<Vec<Vec<u8>>, String>` (async; the files the engines' `FontBook` resolves `family` to: system, library) | `web/document-fonts.ts` (loads a document's fonts into the editor) |
| `workspace.listPageFiles` | `Pages::files(id: String, sys) -> Result<Vec<PageFile>, String>` (`{ path, kind: "asset"/"source", size }`) | `store/index.ts` `OpenPage.files` / `sources`; `web/composables/usePageFiles.ts` |
| `workspace.readPageFile` | `Pages::read_file(id: String, path: String, sys) -> Result<Option<Vec<u8>>, String>` (async) | `store/index.ts` `OpenPage.files` + `AssetStore.get` |
| `workspace.writePageFile` | `Pages::write_file(id: String, path: String, data: Vec<u8>, sys) -> Result<(), String>` (async; text < 1 MiB to `sources`, else an asset; the open page's engine gets it) | `store/sources.ts` `sourceText`; `store/assets.ts` |
| `workspace.renamePageFile` | `Pages::rename_file(id, from: String, to: String, sys) -> Result<bool, String>` | `store/assets.ts` `freePath`; `web/composables/usePageFiles.ts` |
| `workspace.removePageFile` | `Pages::remove_file(id, path: String, sys) -> Result<(), String>` | `web/composables/usePageFiles.ts` |
| `workspace.putAsset` | `Pages::put_asset(data: Vec<u8>, sys) -> Result<String, String>` (content key as `assetKey`) | `tauri/store.rs` `store_asset_put` (487); `store/assets.ts` `assetKey` |
| `workspace.getAsset` | `Pages::get_asset(key: String, sys) -> Result<Option<Vec<u8>>, String>` | `tauri/store.rs` `store_asset_get` (497) |
| `engine.setEngineFile` | `Typst::set_file(engine_id: u32, path: String, data: Vec<u8>) -> Result<(), String>` (async) | `tauri/engine.rs` `engine_set_file` (116) |
| `engine.removeEngineFile` | `Typst::remove_file(engine_id: u32, path: String) -> Result<bool, String>` (async) | `tauri/engine.rs` `engine_remove_file` (138) |

## P2: files around the edges, folders, workspaces, import, HTML

| Facade stub | Rust to add | Ports |
| --- | --- | --- |
| `files.openPath` | `Files::open_path(path: String, sys) -> Result<Opened, String>`; only `.typ`/`.mycel`, joins recent | `tauri/files.rs` `typ_arguments`, `open_from_outside`, `file_take_opened` (lib.rs 125–129) |
| `files.revealInFolder` | `Files::reveal(path: String) -> Result<(), String>` (async; an opened path only) | `tauri/files.rs` `file_reveal` (794) |
| `files.renameFile` | `Files::rename(path: String, name: String, sys) -> Result<String, String>` (async) | `tauri/files.rs` `link_rename` (771) |
| `files.closeFile` | `Files::close(path: String)`: forget the read state, stop its watch | `tauri/files.rs` `link_remove` (788) |
| `files.copyIntoWorkspace` | `Files::copy_into_workspace(path: String, sys) -> Result<String, String>` (async; a page with its files) | `web/composables/useDesktop.ts` `copyIntoWorkspace` (584) |
| `files.importDialog` | `Files::import_dialog(sys) -> Result<Option<ConvertedDocument>, String>` (async; `.docx`/`.md`/`.typ`, with files referred to next to it; nothing linked) | `tauri/files.rs` `file_open_dialog(forImport)` (547); `web/composables/useDesktop.ts` `importCopy` |
| `files.convertDocument` | `Files::convert(name: String, data: Vec<u8>, present: Option<Vec<String>>) -> Result<ConvertedDocument, String>` (async; `mycel-convert` from `core/crates/convert`, no Typst dependency) | `engine/convert.ts` `convertDocument`; `core/crates/convert-wasm` |
| `project.pickFolder` | new `#[module] Projects` in `ext/project.rs`: `Projects::pick_folder(sys) -> Result<Option<String>, String>` (async). It persists the grant in the app's data folder, as the recent list does, and `scan`/`open`/`write_new` accept only granted folders. Then `project.localFolders`/`addLocalFolder`/`removeLocalFolder` (TS `Storage` today, which can't tell a granted folder from an invented one) move behind `Projects::folders`/`forget_folder`, same signatures. | `tauri/project.rs` `folder_pick_dialog` (319) |
| `project.scanFolder` | `Projects::scan(path: String) -> Result<Vec<FolderProject>, String>` (async) | `tauri/project.rs` `folder_scan` (332) |
| `project.openFolderProject` | `Projects::open(path: String, sys) -> Result<Opened, String>` (async; as `Files` opens, joins recent) | `tauri/project.rs` `folder_open` (339) |
| `project.writeNewInFolder` | `Projects::write_new(dir: String, rel: String, data: Vec<u8>) -> Result<bool, String>` (async) | `tauri/project.rs` `folder_write_new` (356) |
| `project.readProjectFile` | `Projects::read(path: String, rel: String) -> Result<Vec<u8>, String>` (async; inside the folder, size-capped) | `tauri/files.rs` `file_read` (594) |
| `project.saveProjectFile` | `Projects::save_file(path: String, rel: String, data: Vec<u8>, force: bool) -> Result<String, String>` (`"saved"`/`"changed"`) | `tauri/project.rs` `project_save_file` (290) |
| `project.noteProjectFiles` | `Projects::note_files(path: String, rels: Vec<String>) -> Result<(), String>` | `tauri/project.rs` `project_note_files` (301) |
| `project.changedProjectFiles` | `Projects::changed_files(path: String) -> Result<Vec<String>, String>` (async) | `tauri/project.rs` `project_changed_files` (308) |
| `project.missingProjectFiles` | `Projects::missing(path: String, rels: Vec<String>) -> Result<Vec<String>, String>` (async) | `tauri/files.rs` `file_missing` (818) |
| `workspace.listWorkspaces` | new `#[module] Workspaces` (`ext/workspace.rs`): `Workspaces::list(sys) -> Result<Vec<WorkspaceEntry>, String>` (registry doc `mycel-workspaces`) | `store/workspaces.ts` `WorkspaceRegistry.list` |
| `workspace.currentWorkspace` | `Workspaces::current(sys) -> Result<WorkspaceEntry, String>` | `web/composables/useWorkspace.ts` |
| `workspace.createWorkspace` | `Workspaces::create(name: String, sys) -> Result<WorkspaceEntry, String>` | `store/workspaces.ts` |
| `workspace.renameWorkspace` | `Workspaces::rename(id: String, name: String, sys) -> Result<(), String>` | `store/workspaces.ts` |
| `workspace.switchWorkspace` | `Workspaces::switch_to(id: String, sys) -> Result<(), String>` (async; closes open pages, reopens the index under its prefix; fires `Pages` change) | `web/composables/useWorkspace.ts` `leaveFor` (237) |
| `workspace.deleteWorkspace` | `Workspaces::delete(id: String, sys) -> Result<(), String>` (async; its docs and unshared assets) | `web/composables/useWorkspace.ts` `deleteWorkspace` (245) |
| `workspace.workspaceSettings` | `Workspaces::settings(sys) -> Result<WorkspaceSettings, String>` | `store/index.ts` `Workspace.settings` (318) |
| `workspace.setWorkspaceSettings` | `Workspaces::set_settings(settings: WorkspaceSettings, sys) -> Result<(), String>` | `web/composables/useWorkspace.ts` `update` |
| `workspace.linksFrom` | `Pages::links_from(id: String, sys) -> Result<Vec<PageInfo>, String>` (`mycel://page/` links in the fragment) | `store/index.ts` `linksFrom` (400), `pageLinksIn` |
| `workspace.linkedFrom` | `Pages::linked_from(id: String, sys) -> Result<Vec<PageInfo>, String>` | `store/index.ts` `linkedFrom` (408) |
| `workspace.collectAssets` | `Pages::collect_assets(sys) -> Result<u32, String>` (async; every workspace's used keys kept) | `store/index.ts` `collectAssets` (722); `tauri/store.rs` `store_asset_keys`/`store_asset_delete` |
| `engine.exportHtml` | `Typst::html(engine_id: u32) -> Result<HtmlOutput, String>` (async) | `tauri/engine.rs` `engine_html` (419) |
| `library.cachedPackages` | `Library::cached_packages(sys) -> Result<Vec<CachedPackage>, String>`; `settle.rs` `package()` keeps archives under the app's data folder | `engine/index.ts` `cachedPackages` (Cache API on main) |
| `library.clearPackageCache` | `Library::clear_package_cache(sys) -> Result<(), String>` | new |

## Parity: main's 73 desktop commands (`tauri/lib.rs` `handlers()`)

✔ = implemented in the facade today; stub = listed above; inside = Rust does it with no TS call; n/a = no
counterpart on NSH.

| Command(s) | Here |
| --- | --- |
| `engine_compile` | ✔ `engine.compile` (`Typst.compile`) |
| `engine_typst_to_blocks`, `engine_blocks_to_typst` | ✔ `engine.toBlocks` / `toTypst`; spans: stub `engine.serialize` |
| `engine_set_main`, `engine_resolve_resource`, `engine_resolve_resource_error`, `engine_add_package_archive` | inside (`preview.rs`, `settle.rs`); library packages via `library.addLibraryPackage` |
| `engine_set_context`, `engine_set_today` | inside `Typst.compile` (both still missing there, P0 note) |
| `engine_set_file`, `engine_remove_file` | stubs `engine.setEngineFile` / `removeEngineFile` (pages and files load their own: `Pages.open`, `Files.load`) |
| `engine_add_font`, `engine_alias_family` | inside, via `library.addLibraryFont` |
| `engine_close` | stub `engine.closeEngine` |
| `engine_jump_from_click`, `engine_jump_from_cursor`, `engine_regions`, `engine_editor_regions`, `engine_layout_regions`, `engine_texts`, `engine_render_snippet` | stubs, same names in `engine` |
| `engine_package_functions`, `engine_template_starter`, `engine_template_file`, `engine_plugin_manifest`, `engine_used_packages`, `engine_pdf`, `engine_html`, `engine_highlight` | stubs in `engine` (`exportPdf`, `exportHtml`) |
| `engine_package_paths`, `engine_package_file` | inside (`bundle.rs` packs the used packages) |
| `store_doc_load`, `store_doc_append`, `store_doc_compact` | inside (`store.rs`, `ydoc.rs`; pages via `workspace.openPage`/`editPage` ✔) |
| `store_doc_remove` | inside `workspace.deletePage` (stub) |
| `store_asset_put`, `store_asset_get`, `store_asset_delete`, `store_asset_keys` | stubs `workspace.putAsset` / `getAsset` / `collectAssets` |
| `store_meta`, `store_set_meta` | inside (index state); the menu-bar flag is in NSH `Storage` (`app.setMenuBarHidden` ✔) |
| `file_open_dialog` | ✔ `files.openDialog`; `forImport`: stub `files.importDialog` |
| `file_take_opened` (+ `files-opened` event) | ✔ `files.onOpenFiles` (`Application.on("openFiles")`) + stub `files.openPath` |
| `file_read` | ✔ `files.loadFiles` (`Files.load`); single file: stub `project.readProjectFile` |
| `file_save`, `file_save_as_dialog` | ✔ `files.saveFile` / `saveFileAs` |
| `file_save_bytes` | stub `files.saveBytesDialog` |
| `file_missing` | stub `project.missingProjectFiles` |
| `file_write_new` | inside `Files.saveAs` (takes the page's files along) |
| `file_opened_bytes` | n/a: Rust unpacks `.mycel` itself |
| `file_reveal` | stub `files.revealInFolder` |
| `link_check`, `link_reload`, `link_keep` | ✔ `files.checkFile` / `reloadFile`; keep = `saveFile(…, force: true)` |
| `link_rename`, `link_remove` | stubs `files.renameFile` / `closeFile` |
| `link_get`, `link_find`, `link_opened` | **to add (P1, lane R)**: decided 2026-12-09, an opened file is a workspace page linked to its path, as on main (`tauri/files.rs` links, `web/composables/useDesktop.ts`). `files.ts` gains `linkOf(pageId)`, `pageOfPath(path)`, `openedPages()`; the path-keyed calls stay as the layer under it |
| `link_watch` (+ `linked-file-changed` event) | ✔ `files.watchFile` (`Files.on`) |
| `project_save_file`, `project_note_files`, `project_changed_files`, `folder_pick_dialog`, `folder_scan`, `folder_open`, `folder_write_new` | stubs in `project` |
| `update_check`, `update_download`, `update_install` | ✔ `app.checkUpdate` / `downloadUpdate` / `installUpdate` (`nsh/updater`) |
| `menu_bar_show` | ✔ `app.setMenuBarHidden(false)` |
| `menu_bar_peek`, `menu_bar_end_peek` | n/a: `Menu.setMenuBar("autoHide")` peeks on Alt itself |

Other native code on main: `menu.rs` → ✔ `app.applicationMenu` / `onMenuCommand`; `recent.rs` → ✔ `Files.recent`;
`watch.rs` → ✔ `Files.on`; `thumbnail.rs` → inside `bundle.rs`; `migrate.rs` (IndexedDB copy), `webkit.rs`, `ipc.rs`,
`export.rs` (mobile) → n/a.
