# Native TODO: what `mycel-native` must add behind `src/native/`

Every facade function that throws or rejects with `NotNative("<module>.<fn>")` is listed here once, with the Rust
`#[native_module("mycel-native")]` item that fills it and the main code it ports. Paths: `tauri/` =
`apps/desktop-mobile/src-tauri/src/`, `web/` = `apps/web/src/`, `store/` = `core/packages/store/src/`,
`engine/` = `core/packages/engine/src/`, `ext/` = `apps/desktop/ext/mycel-native/src/`.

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

Done (lane R, 2026-12-09): every P0 stub is real. `Typst.compile` now sets today's date (local time on Unix, UTC
elsewhere) before each compile, and each engine's `page.json` context as main's engine host sets it; `PageInfo` carries
`titleSource` and `createdAt`.

## Changed signatures

None of the facade's existing signatures. `library.installPlugin(manifest)` sends only `manifest.spec`: Rust reads the
manifest itself, so the granted hosts are the package's own, never the caller's. Added (P1, lane R):

- `files.reloadLinked(pageId)` (third pass): "load theirs" for an open file's page whose file changed; flush pending
  edits first, open the page again after. `workspace/linked.ts` takes its file calls as an optional third argument
  (`LinkedIo`) so a test can drive it, and exposes `notices` for `FileNotice`, whose prop is now `NoticeSource`.

- `files.linkOpened(pageId, path, saved)`, `files.linkOf(pageId)`, `files.pageOfPath(path)`, `files.openedPages()`
  and the types `FileLink`, `LinkedPage`: opened files as workspace pages linked to their path (main's `link_*`).
  `workspace.toPageMeta` is exported for them.

- `workspace.importPage(title, source, files)` (fourth pass, `Pages.import`): a page of the tree made from an import
  (`files.importDialog`, `files.convertDocument`). The workspace backend (`src/workspace/backend.ts`) gained
  `renameFile`, `importDialog` and `importPage` (stand-ins in `memory.ts`); the store gained `renameFile`,
  `importDocument` and the hook `flush` (pending edits, written before `copyIntoWorkspace`). `useLinkedFiles` takes
  an optional fourth argument (`ProjectIo`: a page's files, `saveProjectFile`, the overwrite question), its store
  needs `refresh`, and it returns `saveAs(id)`. `linked.ts` exports `pageFilesOf(id)`.

Doc changes the UI lanes should know:

- `project.localFolders` / `addLocalFolder` / `removeLocalFolder` (fourth pass): the list is Rust's now
  (`folders.json` in the app's data folder; the TS `Storage` key `mycel:local-folders` isn't read), and
  `addLocalFolder` rejects a folder `pickFolder` didn't give this run. Rust reads (scan, open, write, reveal) only a
  folder picked this run or in the list. `saveProjectFile`, `noteProjectFiles` and `changedProjectFiles` need the main
  file linked to a page (`files.linkPage`); linking a `.typ` page notes the files it took, so `noteProjectFiles` is for
  files added since. `files.revealInFolder` also takes a path inside such a folder (a project not opened yet).
  `files.importDialog` also reads `.mycel` files; `files.saveFileAs` with `from` `null` takes the files of the
  workspace page open in `engineId` (a `.mycel` packs them, a `.typ` gets them beside it).

- `files.linkPage`: a page linked before whose file changed while Mycel was closed takes the file's content when it
  had no unsaved changes; with unsaved changes it keeps them and `checkFile` says `"changed"` (an unforced
  `saveFile` refuses), as main's `reviewLinked` asks. `saveFile` on a linked page's file updates its link
  (`linkOf(id).saved`), and a `.mycel` file is written with the linked page's files.

- `engine.highlight`: a span's `tag` is Typst's CSS class without `typ-` (`key`, `str`, `func`, `num`, `math-delim`,
  `math-op`, …), as this file always said; the facade's doc used to say `keyword`, `string`, `math-delimiter`. Spans
  never overlap: a run inside a tagged node carries the innermost tag.
- `engine.compileDetails`: `pageSizes` and `pageKeys` are the shown pages', the last successful compile's (a failed
  compile keeps showing them); it rejects before an engine's first compile.

- `engine.editorRegions`: `pages` holds only the pages the preview's won't do for (a block inside a call's box);
  for a plain block it is empty and the preview's page is cropped, as on main.

## P1: rendered blocks, templates, plugins, the library, page files

Done (lane R, 2026-12-09): every `engine` P1 stub (`fontFaces` from the engines' font book, deduplicated by file; regions, crops, snippets, texts, project files,
package functions, used packages, template starters and files, plugin manifests, built-in plugins), and the file links.
`templateStarter`, `packageFunctions` and `pluginManifest` fetch the packages they need from Typst Universe first.
The five page-file calls (`listPageFiles`, `readPageFile`, `writePageFile`, `renamePageFile`, `removePageFile`) and
`workspace.collectAssets` (P2) are done too. `collectAssets` keeps every asset key any stored document names (every
workspace's pages and index, so library packages and fonts), and runs under the workspace's lock; an asset put with
`putAsset` in the last ten minutes that nothing names yet is kept as being added (main's `storing` set, which its caller passes as `keep`).
The `library` module's fonts, plugins, granted hosts and `onLibraryChanged` are done (`ext/library.rs`; fonts in main's
index map `fonts`; plugins and allowed hosts in this device's `device_grants` table since schema 1, `ext/device.rs`, not
in the shared index): every engine gets the fonts, and `settle.rs` allows the granted hosts.

Done (lane R, third pass): the library's packages (`libraryPackages`, `addLibraryPackage`, `removeLibraryPackage`,
`addLibraryFolder`; `ext/package.rs` plans and packs them as main's `planPackage`/`tarGz`, the index map `library`
holds main's entries), loaded lazily: an engine gets `@local/name:version` from the library when a document imports
it (`settle.rs`), and engines that had a replaced version get the new one. A library template's starter imports the
library's version (main's `pinLocalImports`, in `Typst.templateStarter`). Universe packages are kept on disk under the
app's data folder (`packages/<namespace>/<name>-<version>.tar.gz`), so `cachedPackages` / `clearPackageCache` are real.
Family aliases: a font request for a family Mycel can't ship is answered with `alias_family` to its stand-in
(`fonts/index.json`'s aliases, copied into `settle.rs`), which helps only where an engine has the stand-in
(installed on the system or added to the library); the package ships the font store since lane N (PARITY "Runtime fonts").

The workspaces (`listWorkspaces`, `currentWorkspace`, `createWorkspace`, `renameWorkspace`, `switchWorkspace`,
`deleteWorkspace`, `workspaceSettings`, `setWorkspaceSettings`) are done: `ext/workspaces.rs`, module `Workspaces`, keeps
main's registry document `mycel-workspaces`. Since schema 1 each workspace's documents are named by its id
(`ws/<id>/index`, `ws/<id>/page/<page>`, `ext/names.rs`); `ext/upgrade.rs` renames main's (`${prefix}mycel-index`,
`${prefix}mycel-page-<id>`) once, so a database copied from the desktop app still opens its workspaces.
The choice is the data folder's `workspace` file (main's `localStorage` `mycel:workspace`). Switching opens the other
index (calls already running finish on the one left), resets the library's fonts and hosts, and fires `Pages` change.
Delete is refused for the open workspace and the last one (the store switches first, as main does); it takes the entry
off the list, then erases the pages, their file links and the index, then the assets only that workspace named. A file
linked to another workspace's page isn't linked here: opening it makes a page in this workspace and moves the link.

## P2: files around the edges, folders, workspaces, import, HTML

Done (lane R, fourth pass): no stub is left (`grep -c 'otNative("' src/native/*.ts` is 0 outside the tests).

- Folder projects: `ext/project.rs`, module `Projects` (main's `project.rs`, `file_read`, `file_missing`): the folder
  dialog, the sidebar's folders (`folders.json`), scan, open, write new, and a project's other files read, saved
  against the `link_files` table (what Mycel last read or wrote), noted, listed when changed or missing. Grants as
  under "Doc changes" above. Saving an open `.typ` page writes its other files beside it (`linked.ts` `writeFiles`,
  main's `writeFiles`), asking before overwriting one changed on disk.
- Import: `Files.importDialog` (`.docx`, Markdown, `.typ`, `.mycel`) and `Files.convert` (`mycel-convert` by path,
  core unchanged), `Pages.import` for the page; File > Import… is the store's `importDocument`.
- `Files.copyIntoWorkspace`: the linked page's Yjs state copied into a new page of the tree (`workspace::copy_linked`).
- Engines drop the old workspace's library fonts on a switch: Typst can't unload a font, so `workspace::reopen`
  starts every engine afresh (`renew_engines`, same ids) when the old library had fonts, before the new one's reach
  them. What the engines were given goes too; the next page open and compile give it again (the standalone
  document's engine gets its files back on its next open or save).

Not done: a page with child pages moved out by Save As (its children stay in the tree under a page that
left it; not checked against main).


## Parity: main's 73 desktop commands (`tauri/lib.rs` `handlers()`)

✔ = implemented in the facade today; stub = listed above; inside = Rust does it with no TS call; n/a = no
counterpart on NSH.

| Command(s) | Here |
| --- | --- |
| `engine_compile` | ✔ `engine.compile` (`Typst.compile`) |
| `engine_typst_to_blocks`, `engine_blocks_to_typst` | ✔ `engine.toBlocks` / `toTypst`; spans: ✔ `engine.serialize` |
| `engine_set_main`, `engine_resolve_resource`, `engine_resolve_resource_error`, `engine_add_package_archive` | inside (`preview.rs`, `settle.rs`); library packages via `library.addLibraryPackage` |
| `engine_set_context`, `engine_set_today` | inside `Typst.compile` ✔ |
| `engine_set_file`, `engine_remove_file` | ✔ `engine.setEngineFile` / `removeEngineFile` (pages and files load their own: `Pages.open`, `Files.load`) |
| `engine_add_font`, `engine_alias_family` | inside, via `library.addLibraryFont` |
| `engine_close` | ✔ `engine.closeEngine` |
| `engine_jump_from_click`, `engine_jump_from_cursor`, `engine_regions`, `engine_editor_regions`, `engine_layout_regions`, `engine_texts`, `engine_render_snippet` | ✔ same names in `engine` (crops and snippets drawn to PNG with resvg) |
| `engine_package_functions`, `engine_template_starter`, `engine_template_file`, `engine_plugin_manifest`, `engine_used_packages`, `engine_pdf`, `engine_highlight` | ✔ in `engine` (`exportPdf`); built-in plugins: ✔ `engine.builtinPlugins` |
| `engine_html` | ✔ `engine.exportHtml` (`Typst.html`) |
| `engine_package_paths`, `engine_package_file` | inside (`bundle.rs` packs the used packages) |
| `store_doc_load`, `store_doc_append`, `store_doc_compact` | inside (`store.rs`, `ydoc.rs`; pages via `workspace.openPage`/`editPage` ✔) |
| `store_doc_remove` | inside ✔ `workspace.deletePage` |
| `store_asset_put`, `store_asset_get`, `store_asset_delete`, `store_asset_keys` | ✔ `workspace.putAsset` / `getAsset` / `collectAssets` |
| `store_meta`, `store_set_meta` | inside (index state); the menu-bar flag is in NSH `Storage` (`app.setMenuBarHidden` ✔) |
| `file_open_dialog` | ✔ `files.openDialog`; `forImport`: ✔ `files.importDialog` (`Files.importDialog`, converting with `mycel-convert`) |
| `file_take_opened` (+ `files-opened` event) | ✔ `files.onOpenFiles` (`Application.on("openFiles")`) + `files.openPath` (an absolute `.typ`/`.mycel` path; the UI links the canonical path it returns) |
| `file_read` | ✔ `files.loadFiles` (`Files.load`); single file: ✔ `project.readProjectFile` (`Projects.read`) |
| `file_save`, `file_save_as_dialog` | ✔ `files.saveFile` / `saveFileAs` |
| `file_save_bytes` | ✔ `files.saveBytesDialog` |
| `file_missing` | ✔ `project.missingProjectFiles` (`Projects.missing`) |
| `file_write_new` | inside `Files.saveAs` (takes the page's files along) |
| `file_opened_bytes` | n/a: Rust unpacks `.mycel` itself |
| `file_reveal` | ✔ `files.revealInFolder` (`Files.reveal`, nsh-core `reveal_path`; opened files, and files in a folder added to Mycel) |
| `link_check`, `link_reload`, `link_keep` | ✔ `files.checkFile`; reload = `files.reloadLinked(pageId)` (`Pages.reloadLinked`: the page takes its file's content); keep = `saveFile(…, force: true)` (writes at once; main's `link_keep` only lets the next save overwrite) |
| `link_rename`, `link_remove` | ✔ `files.renameFile` (`Files.rename`; the linked page follows); ✔ `files.closeFile` (`Files.close`), then `workspace.deletePage` drops the link |
| `link_get`, `link_find`, `link_opened` | ✔ `files.linkOf` / `pageOfPath` / `linkOpened`, and `files.openedPages` (the "Open files" list): an opened file is a workspace page linked to its path, as on main (decided 2026-12-09); the path-keyed calls stay as the layer under it. `files.linkPage` (`Pages.linkPage`) makes or finds the page for an opened file, which the sidebar's open flow uses. The workspace seeds the opened files from the `links` table when it opens, so a linked page's file saves, checks and watches after a restart; a save updates the link. The link calls run off the UI thread |
| `link_watch` (+ `linked-file-changed` event) | ✔ `files.watchFile` (`Files.on`) |
| `project_save_file`, `project_note_files`, `project_changed_files`, `folder_pick_dialog`, `folder_scan`, `folder_open`, `folder_write_new` | ✔ `project.*` (`Projects`, `ext/project.rs`) |
| `update_check`, `update_download`, `update_install` | ✔ `app.checkUpdate` / `downloadUpdate` / `installUpdate` (`nsh/updater`) |
| `menu_bar_show` | ✔ `app.setMenuBarHidden(false)` |
| `menu_bar_peek`, `menu_bar_end_peek` | open: `Menu.setMenuBar("autoHide")` peeks on Alt only for a bar NSH draws itself, and a view's `onKeyDown`/`onKeyUp` hear Alt alone only while no native input (both editors' caret sinks) has the keyboard, so nothing in nsh 0.8.1 sees Alt alone while typing; not wired (PARITY "Menu bar hide, show, peek") |

Other native code on main: `menu.rs` → ✔ `app.applicationMenu` / `onMenuCommand`; `recent.rs` → ✔ `Files.recent`;
`watch.rs` → ✔ `Files.on`; `thumbnail.rs` → `ext/thumbnail.rs` (`--thumbnail`, run from `native()` before the platform starts; `bundle.rs` writes the PNG); `migrate.rs` (IndexedDB copy), `webkit.rs`, `ipc.rs`,
`export.rs` (mobile) → n/a.

## Added by the UI lanes

Done (lane R, 2026-12-09): `files.linkPage`, `workspace.followContent`, `files.exportBundle` (a workspace page's
files are those of the page open in `engineId`), `engine.previewMain` (lane B3's; `Typst::preview_main`, the engine's
`main_text()` as `compile` set it from `preview::main`, an error before the first compile).

Done (lane S1, 2026-12-10): `workspace.writePageAttrs(id, attrs)` (lane B4's, `src/pages/pages.ts` calls it before each
`Pages.edit` whose document attributes changed) → `Pages::set_attrs(id, attrs_json)` in `ext/workspace.rs`,
synchronous like `Pages::edit`: the keys `template` and `defaultTemplateArgs` (others ignored) go into the page
document's `attrs` map as main's `DocAttrsSync` writes them, `null` removes one, an equal value writes no update; it
refuses a page not open or read-only, saves against the same snapshot check as `edit` and touches the index's
`updatedAt` (the title stays). `edit`'s Typst then starts with the template. Tests: `workspace.rs`
`page_attrs_should_*`.

Also lane S1 (2026-12-10), with no facade change: font requests are answered from Mycel's font store
(`ext/fontstore.rs`, from `settle.rs`), found in the bundled files' `@mycel-native/fonts/store/` (shipped since lane N: `build.rs` lists the store as plain files, `Registry::assets_for`), the repo's
`fonts/store/` at the root or `MYCEL_FONT_STORE` (`Typst.compile` now takes `sys` for the bundled files' folder);
`Files.openRecent` drops a file that is gone and says so; the first run also seeds from the old
`eu.snoozyman.mycel` folder.

## Open (2026-12-10)

Done (lane S1, 2026-12-10), no facade change: the template's title is the automatic title. `page_title` in
`ext/workspace.rs` takes `template_title` (the `attrs.template` arg named `"title"`, its value unwrapped as the
editor's `unwrapContent` by `unwrap_content`, then `*`, `_`, `` ` `` and `\` removed, trimmed, at most 80
characters; a string or anything else gives nothing) before `auto_title`'s heading or text. `Pages::edit` and
`followContent` (`content_title`) use it; `Pages::set_attrs` retitles a page not named by hand when the template's
title changes, removed included. Tests: `workspace.rs` `unwrap_content_should_*`, `the_template_s_title_should_*`.

Done (lane S1, 2026-12-10): `files.readDroppedFiles(paths)` → `Files::read_dropped(paths)` in `ext/files.rs`, async,
`DroppedFile { path, data }`. A file comes back under its name, a folder's files under the folder's name with `/`
between parts, in name order. Left out at any depth: `.git`, `node_modules`, `__MACOSX`, `.DS_Store` and files over
25 MB; symbolic links inside a folder aren't followed, but a dropped or picked path that is a link is (the user named
it). Once a file doesn't fit in 200 MB in all, nothing more is added. A relative path, one that is gone or a top-level
file that can't be read is an error for people (`“a.typ” isn't a full path, so it can't be imported.`, `a.typ
doesn't exist any more.`); an unreadable file or folder inside a dropped folder is left out. Nothing is opened,
linked, granted or put in Recent. **Trust, for review:** NSH hands a drop to the view that listens (`onFileDrop`, here
the TS sidebar), and nsh-core 0.8.1's sources show no hook for a module to see it, so this reads any absolute path TS
hands it; the module headers of `ext/files.rs` and `src/native/files.ts` name it as the one exception to "the UI never
names a path". The store's `importFolder` is now `pickFolder` → `readDroppedFiles([dir])` → `importEntries`, as
main's: every file comes along, nothing joins Recent, a lone `.docx` or Markdown file is converted; a folder or drop
that reads nothing says so. Tests: `files.rs` `a_dropped_*`, `a_drop_should_stop_*`; `native.test.ts`;
`store.test.ts` "a folder's import takes every file…" and the drop test.

Done (lane N, 2026-12-10): `workspace.editPageFile(id, path, edit)` → `Pages::edit_file(id, path, from, to, insert)`
in `ext/workspace.rs`, async as `write_file`. Main: `web/components/pane/SourceFileView.vue` (typing is one delete and
one insert of what changed in the file's `Y.Text`). `from`/`to` are UTF-16 offsets, passed to yrs as they are (every
page document counts UTF-16, `ydoc::options`; another offset kind is refused rather than guessed); `remove_range` and
`insert` run in one transaction through `change_page` (saved, index touched), and the engine showing the page gets
the new text (`files::give_one`). `Err` when `sources[path]` isn't a `Y.Text` (an asset, a chapter kept as blocks, no
such file), or the range is reversed, past the end or inside a character (checked before yrs, whose `remove_range`
panics on a bad index). `src/pane/fileViews.ts: createFileWriter` reads the file before each edit and moves the
view's stretch over a change made elsewhere since (the view's offsets are from the text it last had), writes the
whole text when Rust refuses the edit, and puts two inserts at one place in the same order in the file and the view.
Tests: `workspace.rs` `a_text_file_edit_should_*`; `pane/fileViews.test.tsx` (the fake's `Pages.editFile`, a change
made where the view types, a refused edit written whole).
