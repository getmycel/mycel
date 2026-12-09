# Parity checklist: Tauri desktop app to NSH

Baseline: `main` at acb9fb4, merged into `port/nsh`. Desktop only (Linux, Windows, macOS). Out of scope: embed, service worker, web folder access, mobile layout and Android. Function blocks with a body are deferred (waiting on nsh content node views).

Decisions (2026-12-09):
- **Opened files are linked pages**, as on main: opening a `.typ`/`.mycel` makes (or finds) a workspace page linked to its path; it shows under "Open files", edits save back to the file. The spike's standalone file document is replaced (lane A, with `link_*` from lane R).
- **Own database**, seeded once from the Tauri app's `mycel.sqlite`, never writing to it. `migrate.rs` is only that seed.
- **Updater**: NSH's own (`nsh/updater`, its own `latest.json` and key), set up in lane P; cutover from Tauri installs comes after parity.
- **One menu model**: the shell's command registry (`src/shell/commands.ts`) builds the application menu; lane E gives it main's full layout from `tauri/menu.rs`.
- `webkit.rs` and mobile-only `export.rs` paths are not ported.

Line format: `- [ ] feature — where it lives on main — acceptance`. `[x]` done (PORT.md "Done" or spike code), `[~]` partly done (the line says what is missing), `[ ]` not started.

Path shorthand: `tauri/` = `apps/desktop-mobile/src-tauri/src/`, `web/` = `apps/web/src/`, `editor/` = `core/packages/editor/src/`, `smoke` = `apps/web/e2e/smoke.ts` (step names are its `console.log` lines or the comment above the step), `spike/` = `apps/nsh-spike/`.

## R: native (Rust)

Engine (`tauri/engine.rs`, 31 commands):
- [x] Compile a page to pages and diagnostics — `engine_set_main`, `engine_set_file`, `engine_compile` — type in the editor, the preview and the error list follow (`spike/ext/mycel-native/src/lib.rs`: `Typst.compile`)
- [x] One engine per open pane, freed on close — `engine_close` — Rust makes an engine per id on first use and `Typst.close` (`engine.closeEngine`) frees it with its drawn pages, files and details (`native.test.ts`); the panes calling it is lane A's
- [x] Blocks to Typst and Typst to blocks — `engine_blocks_to_typst`, `engine_typst_to_blocks` — `Typst.toBlocks` / `toTypst`; `schema.test.ts` round-trips Mycel's sample documents
- [x] Requests settle loop (packages, `request()` hosts, refused hosts reported) — `engine_resolve_resource`, `engine_resolve_resource_error`, `engine_set_context` — a page importing `@preview/oxifmt:0.2.1` compiles; a request to an unallowed host is listed under the preview (smoke: "plugins work")
- [x] Package archives kept across restarts, used-package list — `engine_add_package_archive`, `engine_used_packages`, `engine_package_paths`, `engine_package_file` — `engine.usedPackages` lists them; Universe packages are kept under the app's data folder (`packages/`, `settle.rs`; `library.cachedPackages` / `clearPackageCache`), and the last compile's are packed into `.mycel`; a restart compiles without asking Universe again (smoke: "Packages are cached") (`settle.rs` tests; not tried by hand)
- [x] Library packages (`@local/name:version`) — `engine_add_package_archive`, `useLibrary.ts` `uploadPackage`, `utils/packages.ts` — upload a `.zip`, `.tar.gz` or folder with a `typst.toml`; a page importing `@local/name:version` compiles (`library.addLibraryPackage` / `addLibraryFolder` / `libraryPackages` / `removeLibraryPackage`, `ext/package.rs`; an engine loads one when a document imports it; a library template's starter is pinned to the stored version; `package.rs` tests)
- [x] Built-in plugin catalog and manifest — `engine_plugin_manifest` — `plugins.rs` resolves `@mycel/<name>:<ver>` from `core/plugins`; `engine.pluginManifest` / `builtinPlugins` give the manifest (commands, permissions, hosts) to the UI
- [x] System fonts — `engine::system_fonts` (thread started in `lib.rs` setup) — a page naming an installed font shows it
- [~] Workspace fonts and family aliases — `engine_add_font`, `engine_alias_family` — add a .ttf in the Library, a page naming it compiles with it (smoke: "fonts work") (`library.addLibraryFont` stores the font in the workspace and gives it to every engine, made or to come, `ext/library.rs`; family aliases: a family Mycel can't ship, `Times New Roman`, is drawn with its stand-in from `scripts/font-store.ts`'s table, but only when an engine has the stand-in, since the font store isn't shipped; the smoke step is not tried by hand)
- [x] Remove a project file from the engine — `engine_remove_file` — delete an image from a page; the preview shows the error, "Remove unused" clears it
- [x] Today's date for the document — `engine_set_today` — `#datetime.today()` shows today (`Typst.compile` sets it before each compile: local date on Unix, UTC elsewhere; `details.rs`)
- [x] Preview click and caret to source/preview position — `engine_jump_from_click`, `engine_jump_from_cursor` — click text in the preview, its block is selected (smoke: "Click-to-block") (`engine.jumpFromClick` / `jumpFromCursor`, `serialize` for block spans, `compileDetails.pageSizes` for the PNG's scale; `native.test.ts`)
- [x] Block spans for editor and preview — `engine_regions`, `engine_editor_regions`, `engine_layout_regions`, `engine_texts` — diagnostics land on blocks; heading numbers and looks reach the editor
- [x] One block rendered on its own — `engine_render_snippet` — math/raw block shows its rendering in the editor
- [~] Template starters and package functions — `engine_package_functions`, `engine_template_starter`, `engine_template_file` — New from template makes a page that compiles; `/` menu lists the template's functions (`engine.packageFunctions` tested on a built-in plugin, offline; `templateStarter` / `templateFile` fetch from Typst Universe and have no test yet)
- [x] PDF export — `engine_pdf` — Export PDF writes a valid PDF named after the page (smoke: "PDF export downloads the last compile") (`engine.exportPdf` + `files.saveBytesDialog`; the menu item is lane E's)
- [x] HTML export — `engine_html` — Export HTML writes Typst's HTML with a stylesheet (smoke: "HTML export") (`engine.exportHtml` → `Typst.html`, warnings for what HTML ignores; the stylesheet and the save are the dialogs lane's `exports.ts`; not tried by hand)
- [x] Highlight Typst for source fields — `engine_highlight` — source editor and atom fields are coloured by Typst's own parser (smoke: "Typst's own highlighter") (`engine.highlight`: tokens with UTF-16 offsets, not HTML)

Store (`tauri/store.rs`, 10 commands):
- [x] Page documents as Yjs updates, compaction after 64 — `store_doc_load`, `store_doc_append`, `store_doc_compact` — `parity/parity.ts`: 16 of 16 pages read back the same with yjs
- [x] Remove a page's document — `store_doc_remove` — delete a page, its updates and assets are gone (`workspace.deletePage`: the page, what is inside it, their documents, asset refs and links; assets themselves go with `collectAssets`). A change that only deletes (a paragraph, a page) is saved too: change detection compares delete sets, not just the state vector
- [x] Assets (images, files by key) — `store_asset_put`, `store_asset_get`, `store_asset_delete`, `store_asset_keys` — `workspace.putAsset` / `getAsset` store and read by SHA-256 key as main; a page's files are listed, read, written, renamed and removed (`workspace.*PageFile`); `collectAssets` deletes what no stored document names, but keeps an asset `putAsset` stored in the last ten minutes that is still being added to a page, as main's `storing` (`workspace.rs` tests)
- [ ] Meta table (workspace index, menu-bar-hidden flag, recent list) — `store_meta`, `store_set_meta` — index and flags survive a restart

Files on disk (`tauri/files.rs`, 18 commands):
- [x] Open with the system dialog — `file_open_dialog` — Ctrl+O picks a .typ or .mycel and shows it
- [ ] Open for import (copy, not linked; .docx, .md, .zip) — `file_open_dialog(forImport)` — File > Import… makes a new page, the file stays untouched
- [~] Files opened from outside (command line, file manager, second launch, macOS Finder) — `file_take_opened`, `files-opened` event, `typ_arguments`, `open_from_outside` — `mycel file.typ` opens it (`files.openPath` is native: an absolute `.typ`/`.mycel` path opens and becomes its linked page; the hand-over itself is lane P's; not tried by hand)
- [x] Read files the document refers to, followed through `#include` — `file_read`, `file_opened_bytes` — a PNG and an included file show in the preview (`Files.load`)
- [x] Save atomically, refuse when changed on disk unless forced — `file_save` — rename-over reload and Keep mine overwriting (PORT.md GTK checks)
- [x] Save As, `.mycel` by default, `.typ` by extension — `file_save_as_dialog` — Save As with a new name writes the chosen format
- [x] Save generated bytes with a native dialog (exports) — `file_save_bytes` — Export PDF/.mycel/HTML/.zip opens a save dialog (`files.saveBytesDialog`)
- [ ] Which referenced files are missing — `file_missing` — open a page whose image is gone, the notice names it
- [ ] Write a new file next to the linked file, never replacing one — `file_write_new` — save a page with an added image; the image appears beside the .typ
- [~] Show in the file manager — `file_reveal` — "Show in folder" opens the folder with the file selected (native: `Files.reveal`; opened files, folder projects wait on `Projects`)
- [x] Link between a page and its file (get, find, opened, check, keep, reload) — `link_get`, `link_find`, `link_opened`, `link_check`, `link_keep`, `link_reload` — Rust links a page to its file (`files.linkPage` / `linkOpened` / `linkOf` / `pageOfPath` / `openedPages`, the SQLite `links` table as on main); opening a file shows its linked page under "Open files"; the links seed the opened files at start, so a linked page saves, checks and watches after a restart; a file changed while its page had edits is a conflict, not an overwrite; a page linked to a `.mycel` file compiles with the packages it carries, offline, and saves and exports with them (`workspace.rs` and `files.rs` tests)
- [~] Rename the linked file — `link_rename` — click the file name in the header, type a name, the file is renamed on disk (keeps extension) (native: `Files.rename`, the linked page follows; the header UI is not wired yet)
- [x] Remove the link — `link_remove` — Close file leaves the file on disk (`files.closeFile`, then `deletePage` drops the link)

Projects and folders (`tauri/project.rs`, 7 commands):
- [ ] Save a project's other file, ask when changed on disk — `project_save_file` — save a page with a chapter edited; a chapter changed outside asks to overwrite
- [ ] Note files as read — `project_note_files` — after loading from disk nothing counts as unsaved
- [ ] Changed project files — `project_changed_files` — a chapter changed outside is reported
- [ ] Pick a folder — `folder_pick_dialog` — Add folder… opens the system folder picker
- [ ] Scan a folder for Typst projects — `folder_scan` — sidebar lists main.typ projects and loose .typ files
- [ ] Open a folder project — `folder_open` — a project opens with its files
- [ ] Write a new file in a folder — `folder_write_new` — Export to folder… writes `<name>/main.typ` and its files

Watching, recent, update, menu bar:
- [~] Watch linked files' folders, debounced, bytes compared — `watch.rs: link_watch`, event `linked-file-changed` — spike watches the open file's folder (400 ms); other files of a page (chapters, bibliography) are not watched
- [x] Recent list of 10, kept across restarts, Clear Recent — `recent.rs: RecentList`, `build_submenu`, `clear-recent` — File > Open Recent lists files, choosing one opens it
- [ ] A recent file that no longer exists is dropped with a notice — `recent.rs: handle_menu_item`, `notify` event — pick a deleted file, a message shows and the entry goes
- [ ] Update check, download, install and restart — `update.rs: update_check`, `update_download`, `update_install` — see P
- [ ] Menu bar hide, show, peek — `menu.rs bar: menu_bar_show`, `menu_bar_peek`, `menu_bar_end_peek` — Ctrl+M hides it, Alt shows it once, Ctrl+M brings it back, state survives a restart
- [ ] Single instance — `lib.rs: tauri_plugin_single_instance` — a second launch hands its files to the running window and focuses it
- [ ] Window size, position, maximized, fullscreen remembered — `lib.rs: tauri_plugin_window_state` — resize, quit, relaunch; same geometry
- [ ] Close request asks about unsaved linked files — `desktop.ts: onCloseRequested`, `useDesktop.ts: confirmUnsaved` — close with an unsaved file, the dialog offers Close or Cancel
- [ ] Old identifier folders moved (`eu.snoozyman.mycel` to `dev.getmycel.mycel`) — `migrate.rs: old_identifier_folders` — decide if NSH needs it (see ambiguities)
- [ ] Thumbnailer mode — `thumbnail.rs: mycel-app --thumbnail <in> <out> [size]` — runs on a .mycel and writes its first-page PNG; a file without one writes nothing
- [x] WebKitGTK DMABUF workaround — `webkit.rs` — not needed, NSH has no WebView (drop)

## A: workspace and sidebar

Tree and pages:
- [x] Sidebar lists the workspace's pages and folders as a tree, expand/collapse — `web/components/page-tree/Sidebar.vue`, `TreeNode.vue` — `spike/src/pages/PageTree.vue` shows a copy of the desktop's workspace
- [x] Open a page by pressing its row, edits written as Yjs after 300 ms, title and `updatedAt` follow — `useWorkspace.ts`, `useDocumentSession.ts` — edit, read back with yjs (PORT.md)
- [~] New page (button, Ctrl+N, menu) — `commands.ts: new-page`, `useWorkspaceActions.ts: addNode` — a page with an empty first heading holding the caret (smoke: "A new page starts with an empty first heading") (button, palette and menu work; the caret in the first heading is the editor lane's)
- [x] New folder — `commands.ts: new-folder` — folder appears at the top level
- [x] New page or folder inside a row (hover "+", row menu "New page inside", "New folder inside") — `TreeNode.vue` — child appears under the row, expanded (smoke: "New child page")
- [~] Rename inline (Enter, Esc, blur); empty name lets the title follow the first heading again — `TreeNode.vue: finishRename` — renamed titles stop following content (smoke: "Rename it from its row's menu") (Enter and blur commit; empty name calls `followContent`, native now; Escape bound through `keymap`, not shown working in the headless run)
- [x] Delete page or folder with confirm, closes it in every pane — `AppDialogs.vue` ("Delete this page?", "Keep page"), `useWorkspaceActions.ts` — Esc keeps, confirm removes, descendants counted (smoke: "Delete asks first")
- [~] Star or unstar (row menu, header star, Page menu, palette) — `commands.ts: star`, `Sidebar.vue` — page shows under Starred (row menu, header star, palette; the Page menu entry is lane E's)
- [x] Move up, Move down, Move out of parent (row menu) — `TreeNode.vue` — announced through the live region (smoke: "Move out of parent")
- [~] Drag and drop to reorder or nest; marker line or outline; autoscroll near edges; Esc cancels; mouse and pen only — `Sidebar.vue` — "Child page" dropped into "New folder" (smoke: "Drag and drop") (mouse and pen, marker, escape and drop tested; edge autoscroll written, not exercised)
- [~] Right-click, Shift+F10 or Menu key opens the row menu at the pointer — `TreeNode.vue`, `ActionMenu.vue: openAt` — menu opens at the pointer (right-click only; no keyboard opening)
- [~] Ctrl/Cmd-click a row opens it to the side — `TreeNode.vue: activate` — second pane shows it (asks the window for the second pane; showing the page there is lane C)
- [~] Row menu "Open to the side" — `Sidebar.vue` — see C (see C)
- [x] Starred section — `Sidebar.vue` — starred pages listed, right-click gives Open / Open to the side / Remove from starred
- [x] Recent section (top 5, only past 8 pages) — `Sidebar.vue: RECENT_FROM` — appears once there are over 8 pages
- [x] Pages section heading and tree — `Sidebar.vue` — `aria-labelledby="pages-heading"`
- [ ] Open page's ancestors expand to reveal it — `Sidebar.vue` ("Reveal the open page") — open a nested page by palette, its row is visible
- [~] First run: sample pages and a welcome page — `useWorkspace.ts`, `lib.rs: Samples` — spike seeds a copy of the desktop database once (never written to); a fresh install has no pages
- [ ] Automatic page title from the first heading, template's own title for the automatic title — `headingTitle.ts` — type a heading, the row title follows
- [ ] Linked from (backlinks) list under the document — `PageBacklinks.vue` — see B

Sidebar chrome:
- [ ] Show or hide sidebar (header button, Ctrl+Alt+B, palette, View menu) — `commands.ts: toggle-sidebar`, `useSidebarVisibility.ts` — hides, remembered per device (smoke: "sidebar collapsing")
- [ ] Sidebar width dragged by its edge, arrow keys, Home/End, Enter/double-click resets, remembered — `DesktopLayout.vue`, `ResizeHandle.vue`, `useStoredWidth.ts` — smoke: "as wide as their edges are dragged"
- [ ] Narrow window stacks the sidebar above the workspace — `DesktopLayout.vue` — shrink the window
- [~] Footer "Mycel" menu: Library…, Settings…, Keyboard shortcuts, Show menu bar, About — `SidebarFooter.vue`, `commands.ts: WORKSPACE_MENU` — smoke: "menus work (Mycel has the Library)" (built from the registered commands; Library, Shortcuts and Show menu bar wait for lane E to register them)
- [x] Workspace settings cog — `SidebarFooter.vue` — opens the workspace dialog
- [~] About shows version and build in the status — `App.vue: case "about"` — notice reads "Mycel x.y.z (build), a Typst-native workspace." (command registered; the status notice is not built)

Workspaces and spaces:
- [x] Space switcher: Mycel workspace, workspaces, "New workspace…", Open files, folders, "Add folder…", "Remove <folder> from the sidebar" — `SpaceSwitcher.vue` — switch spaces, list changes
- [x] Several workspaces per device, switch reloads — `useWorkspace.ts: WorkspaceRegistry`, `App.vue: switchWorkspace` — switch, pages differ, first keeps old names (native: `ext/workspaces.rs`, main's registry doc and prefixes)
- [x] New workspace dialog (name) — `WorkspaceDialog.vue` — Create
- [~] Workspace settings: name, editor text look ("Like the template" / "Mycel's own look"), "Delete workspace…" when more than one — `WorkspaceDialog.vue` — look applies to the editor text (settings native; look applying to the editor is lane B's)
- [~] Workspace in this app's data folder — `workspace.rs` — spike opens its own seeded copy of `mycel.sqlite`, read-only for the desktop's data

Open files (single files from disk):
- [~] Open file lists under "Open files": name, dirty dot, tooltip path — `OpenFiles.vue`, `useDesktop.ts` — sidebar lists open file pages (dirty dot, tooltip path); `files.linkPage` is native (lane R), so an opened file shows as its linked page; not yet tried by hand in the running app
- [~] Open files row menu: Show in folder, Copy into workspace, Close file (right-click) — `OpenFiles.vue` — Copy makes a workspace page with unsaved edits and files (needs `copyIntoWorkspace`; `files.linkPage` is native)
- [x] Hint text "Each saves to its own file with Ctrl+S." — `OpenFiles.vue` — shown above the rows
- [~] Close file with unsaved changes asks Save / Don't save / Cancel — `useDesktop.ts: closeFile` — dialog "Close file" (`files.linkPage` is native; not yet tried by hand)
- [ ] Save As on a workspace page moves it out of the workspace after a confirm — `useDesktop.ts: saveAs` ("will be saved as a file and leave the workspace") — Save as file
- [x] An outside change to an open file's page, Load theirs / Keep mine — `useDesktop.ts: askAboutLinked` — "File changed on disk" (`workspace/linked.ts`: checked when the page shows, watched while it shows, and found by a refused save; the notice bar `FileNotice` offers Load theirs, Rust `Pages.reloadLinked` refilling the page, and Keep mine, a forced save; a deleted file is announced. Main asks about every change, clean page or not, as here. `linked.test.tsx` presses both; not tried by hand)

Local folders:
- [~] Add folder, project list with refresh, "Looking for Typst documents…", "No Typst documents here." — `FolderProjects.vue`, `useLocalFolders.ts` — add a folder with two projects, both listed (UI done; folder calls are Rust stubs)
- [~] Open a project (click), right-click Open / Show in folder — `FolderProjects.vue` — project opens as a file page (needs `files.linkPage`)
- [ ] Project in the open page is marked current — `SidebarPanel.vue` — row highlighted
- [ ] Export to folder… (Page menu, palette) writes `<name>/main.typ` and files, "Exported to <dir>/main.typ" — `commands.ts: export-to-folder` — folder shows files

Import:
- [ ] Import… menu: Typst document, .mycel or .zip; Word (.docx); Markdown; Folder — `Sidebar.vue` import menu items — each makes a new page (smoke: "importing a folder works")
- [ ] Folder import keeps main.typ, chapter and image with the page — `projectFiles.ts: planImport` — announced
- [ ] Drop files or folders on the sidebar; drop highlight (`data-file-drop`) — `SidebarPanel.vue`, `dropEntries.ts` — smoke: "dropping files on the sidebar imports them"
- [ ] .docx and Markdown conversion with notes of what was left out — `convertImports.ts`, `mycel-convert` — a .docx becomes a page with its look (`template.typ`)
- [ ] Round trip: export zip then import it — smoke: "importing the exported zip works (round trip)"
- [ ] File drops elsewhere are refused — `useFileDropGuard.ts` — dropping on the preview does nothing

## B: editor

Nodes and marks (editor schema, `editor/schema.ts`):
- [x] Paragraph, heading levels, bullet list, ordered list, list item — `editor/schema.ts` — `spike/src/editor/schema.test.ts` round-trips the samples
- [x] Task list and items, checkbox toggles in the editor — `editor/schema.ts: TaskList` — click a checkbox, the source changes
- [x] Blockquote, code block, divider (`horizontalRule`) — StarterKit — same test
- [~] Image block (`#image("a.png", alt:, width:)`) — `editor/image.ts: MycelImage` — spike shows the path, not the picture
- [x] Math block and inline math (`$..$`) as atoms — `editor/schema.ts: MathBlock`, `MathInline` — selected, edit its source, undoable, recompiles
- [x] Raw Typst block and inline (`rawTypst`, `rawInline`) — `editor/schema.ts: RawTypst`, `RawInline` — same
- [x] Call without a body as `functionCall` atom — `editor/schema.ts: FunctionBlock` (no body) — `#repo-card("typst/typst")` shown as its source
- [ ] Function block with a body: header with name and arguments, editable body, form for name and arguments — `editor/function-view.ts` — deferred (waiting on nsh content node views); smoke: "function block editing works"
- [x] Table: 3x3 with header row, cells hold paragraphs, `columns`, `args`, colspan/rowspan — `editor/table.ts` — `spike/src/editor/schema.test.ts` round-trips a table with colspan/rowspan
- [x] Marks that round-trip: bold, italic, underline, strike, code, link — StarterKit marks — schema test
- [x] Marks `color`, `highlight`, `smallcaps`, `sub`, `super` — `editor/style-marks.ts` — spike: looks by attribute (`styleMarks.ts: markStyles`, the RichEditor's `styles.marks`: `color[color=purple]`), unit-tested; tested (`editor.test.tsx`: colours, `rgb("#..")` and highlight read back from the drawn spans)
- [x] Block attributes `id`, `tight`, `label`; document `template` attribute — `editor/schema.ts: BlockAttributes`, `doc-attrs.ts` — schema test fails without them
- [ ] Template and default-template options kept in a Yjs map (`DocAttrsSync`) — `editor/doc-attrs.ts` — template header survives reload
- [x] Document column centred, max 46rem, editor zoom scales it — `EditorPane.vue` — column width holds on a wide window — spike: `editor/zoom.ts`, `Editor.vue`: the column is centred by the content's side padding (at least `px-10`), 736 points at 100% and wider with the zoom; the zoom (50% to 300%, the preview's steps) scales the editor's text sizes, the heading looks and the rendered crops (NSH has no CSS zoom); Ctrl/⌘ +, −, 0 in the editor and Ctrl/⌘ + wheel over it, remembered as `mycel.editorZoom`. Tested (`editor.test.tsx`: the keys change the drawn text size; `zoom.test.ts`); the centred column seen in a window at 1280. Not scaled: the atoms' own source chips and fields

Typing and shortcuts (`ShortcutsDialog.vue` is the list):
- [x] Typst typing rules: `= `, `- `, `+ `, `[ ] `, `*bold*`, `_emph_`, `$x$`, `$$ `, `---`, fenced code — `editor/schema.ts` input rules — smoke: "Typst typing shortcuts work" — spike: each tested (`editor.test.tsx`); `- `, `[ ] ` and fenced code are StarterKit's
- [x] Bold Ctrl+B, Italic Ctrl+I, Underline Ctrl+U, Strikethrough Ctrl+Shift+X, Inline code Ctrl+E — `editor/schema.ts: MycelStrike`, StarterKit — each toggles the mark — spike: each tested (`editor.test.tsx`; StarterKit binds all but Ctrl+Shift+X)
- [x] Link Ctrl+K — `editor/format.ts: LinkShortcut` — opens the link editor for the selection
- [x] Heading 1 to 6 Ctrl+Alt+1..6, Numbered Ctrl+Shift+7, Bulleted Ctrl+Shift+8, Task Ctrl+Shift+9, Quote Ctrl+Shift+B, Code block Ctrl+Alt+C — Tiptap defaults — each converts the block — spike: StarterKit's, each tested (`editor.test.tsx`)
- [x] Tab and Shift+Tab indent and outdent a list item; Shift+Enter line break — Tiptap defaults — in a list — spike: StarterKit's, tested (`editor.test.tsx`)
- [x] Undo and redo, atom edits one step each — `Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+Y` — PORT.md: atom edits are undoable; menu Undo/Redo items are not wired (see E)
- [x] Paste Typst source becomes blocks; Ctrl+Shift+V pastes plain text — `editor/typst-paste.ts` — smoke: "Pasted Typst source turns into blocks" — spike: `editor/paste.ts`, tested (`editor.test.tsx`, `paste.test.ts`); blocks go in at once (Rust imports synchronously)
- [x] Typed call (`#image("a.png")`, `#line()`, `#align(center)[hi]`) becomes a block when the caret leaves; one undo restores the text — `editor/typst-code.ts` — smoke: "a typed call closes the menu and becomes a block" — spike: `editor/typedCode.ts`, tested (`editor.test.tsx`, `typedCode.test.ts`); a call in a list item's first paragraph or a table cell stays text, as main's `canReplace` refuses it
- [x] Typed styling calls become marks, other inline calls become `rawInline` — `editor/style-marks.ts: InlineCalls` — `#text(purple)[hi]` is purple — spike: `editor/styleMarks.ts`, `typing.ts`, tested (`editor.test.tsx`, `typing.test.ts`)
- [x] Enter on a selected atom edits it; Ctrl+Enter finishes math or Typst code; Escape cancels — `editor/source-view.ts` — smoke: "math editing works" — spike: `editor/SourceAtom.vue`, `editor/sourceOpen.ts`, tested (`editor.test.tsx`)
- [x] Backspace in an empty block removes it — `editor/source-view.ts` — smoke: "block sources edit in place, and Backspace removes an empty block" — spike: `editor/SourceAtom.vue`, `editor/sourceOpen.ts`, tested (`editor.test.tsx`)
- [x] Empty line hint "Type / for blocks, # for Typst functions" — `editor/empty-line.ts` — shown on the empty line with the caret only
- [ ] Alt+F10 moves to the formatting toolbar, Escape returns — `FormatBubble.vue`, `useRovingToolbar.ts` — smoke: "formatting bubble and links work (Alt+F10)"

Block menu, reference menu, page links:
- [x] `/` or `#` in an empty paragraph opens a filterable block menu; arrows, Enter or Tab choose, Escape keeps the text — `editor/slash.ts`, `SlashMenu.vue` — smoke: "slash menu works"
- [~] Items: Heading 1, 2, 3, Bulleted, Numbered, Task, Quote, Code block, Math, Typst code, Divider — `editor/slash.ts: SLASH_ITEMS` — each inserts its block — spike: all in `slash.ts`; Heading 2 and Table tested
- [x] Item: Table (3x3, header) — `editor/slash.ts: SLASH_ITEMS` — see Table above
- [ ] Item: Function call (opens the call form) — `editor/slash.ts: functionItem` — deferred with function blocks
- [~] Item: Image — offers the page's images, "Upload new…", or goes straight to a file chooser — `PageView.vue: ImagePicker` — smoke: "slash menu's Image item" (B2: built on the page-file facade and tested with injected files; the dialog and the system file dialog haven't been looked at in a window; thumbnails use the Thumbnail card's page shape)
- [x] Items: functions already used in the page and the template's functions (adds the import) — `editor/slash.ts: usedFunctionItems`, `templateFunctionItem` — insert a template's `#theorem[]` — `spike/src/editor/insert/items.ts` (`templateFunctionItem`: imports the function through the `template` attribute, wraps the emptied paragraph for a body, a bodyless call is a `functionCall`); `insert/items.test.ts` runs the item on a document with a template. Offered from the template package's `packageFunctions` once fetched (the list shows on the next keystroke after it arrives)
- [x] Items: plugin commands (import and call as raw Typst) — `editor/slash.ts: pluginCommandItem` — the GitHub card command inserts import and call (smoke: "plugins work") — `spike/src/editor/insert/items.ts`, `insert/plugins.ts` (built-in plugins; installed ones join once `library.installedPlugins` exists); `items.test.ts` checks the import and call reach the Typst
- [~] `@` opens a reference menu: bibliography entries, labels, "Add a source…" — `editor/reference-menu.ts`, `ReferenceMenu` — smoke: "references work" (B2: menu, labels and sources read from the page's .bib files)
- [~] "Add a source…" dialog: form (Journal article, Book, Conference paper, Book chapter, Web page, Thesis, Report, Other) or paste BibTeX / DOI lookup; key check — `SourceDialog.vue` — smoke: "adding a source works" (B2: dialog, DOI lookup; writes the .bib through the page-file facade)
- [~] `@key` chip shows the citation or label target; unknown keys marked; click jumps — `editor/references.ts` — smoke: "A label reference names its target" (B2: Ctrl/Cmd-click jumps to a label; the printed number comes with B1's rendered references)
- [~] `[[` page-link menu; Ctrl/Cmd-click opens; missing page marked; link title follows the page — `editor/page-links.ts` — smoke: "page links" — `spike/src/editor/links/`: the `[[` menu (arrows, Enter/Tab, Escape keeps the text, "New page …" creates and links), the inserted `mycel://page/<id>` link, a missing page muted and struck through by a decoration (the document stays as it is), the link bubble shows the page's title (or "This page no longer exists") and Open goes to the page, Ctrl/Cmd-click opens it (`@mouseUp` on the editor, `controller.ts: clicked`). Tested: the query, search, link ranges, the trigger and the menu opening (`links/*.test.*`); the click and the missing mark are not driven by a test or looked at
- [~] "Linked from N pages" under the document — `PageBacklinks.vue` — listed, clicking opens (B2: list, title and open built; `workspace.linkedFrom` is native: Rust keeps main's `pageLinks` index on open and edit and reads pages not opened since once, `workspace.rs` tests; sits under the scrolling document, not inside it)

Bubbles and menus:
- [x] Format bubble over a selection: Bold, Italic, Underline, Strikethrough, Highlight, Code buttons — `FormatBubble.vue: markButtons` — each toggles and shows pressed
- [x] Text colour picker: named Typst colours, "None"; tooltip `#text(color)` — `FormatBubble.vue` — colours the selection — spike: tested (`editor.test.tsx`)
- [x] Link bubble at the caret: address, Open, Edit, Remove; link editor Save and Cancel — `FormatBubble.vue`, `useFormatBubble.ts` — smoke: "The caret is in the link now"
- [~] Context menu (right-click, Shift+F10, Menu key): Cut, Copy, Paste, Edit link…, Remove link, Format…, Table…, Insert block below…, Turn into…, Duplicate block, Delete block — `EditorContextMenu.vue` — each acts — spike: right-click and the block handle; no Cut/Copy/Paste, no Shift+F10 or Menu key
- [x] "Turn into…": Text, Heading 1 to 3, Bulleted list, Numbered list, Task list, Quote, Code block — `EditorContextMenu.vue` — current kind marked
- [~] "Format…": Bold, Italic, Underline, Strikethrough, Highlight, Code, Colour…, Link…/Edit link…, Clear formatting — `EditorContextMenu.vue` — marks toggle — spike: built, untested
- [x] "Table…": Insert row above/below, Insert column left/right, Header row, Delete row, Delete column, Delete table — `EditorContextMenu.vue` — smoke: "Table… → Insert column right" — spike: all built; Insert column right tested
- [x] Block actions (find block, duplicate, delete, insert below) — `editor/block-actions.ts` — Duplicate block copies it below

Rendered blocks and look:
- [x] Math, raw Typst and bodyless calls show their rendered crop of the page; click opens the source — `editor/block-render.ts`, `useEngineClient.ts` — smoke: "live plugin and display math show their part of the page render" (`src/editor/looks.ts`, `followLooks.ts`; crops follow the pane's preview compile, so none while the preview is hidden: line 231)
- [x] Rendered block cue (2px rule, hover tag "Typst · click to edit") — CSS in `style.css` — smoke: "strips work (rendered-block cue…)"
- [x] Rendered crops swap without a blank frame — `block-render.ts` — type elsewhere, crops never disappear (smoke: "must swap without a blank frame") (the last look stays until one for the node's source comes; the old image is the new one's placeholder; not yet seen by eye)
- [x] Raw blocks that draw nothing read as a note (comments) or "uses …" (imports) — `editor/raw-kind.ts` — a `//` comment is a muted aside
- [ ] Diagnostics on the block they point at (error/warning class, message after) — `editor/diagnostics.ts` — smoke: "its error shows on the block" (partial: atoms show the messages under them; other blocks get a rule in the margin (`mycelDiagnostics` node decoration) but no message: NSH decorations draw no widget after a block)
- [x] Click in the preview selects and flashes the block — `editor/reveal.ts` — see C — spike: `editor/bridge.ts: revealPath` selects and flashes (node decoration, `REVEAL_FADE`); the editors register their bridge with their pane (`Workspace.vue`), tested (`bridge.test.ts`, the preview's jump tests)
- [x] Headings look like the template (number, font, size, colour) — `editor/heading-look.ts` — thesis template heading shows "2.1" in its font — spike: `editor/headingLook.ts`, `headingNumbers.ts` (after each compile, `engine.texts` of the headings and the first paragraph): the look is the RichEditor's style per heading level (NSH gives node decoration classes to the block, not its text), the number is drawn in the content layer over a spacer widget; the engines' fonts are registered (`documentFonts.ts`). Tested (`looks.test.tsx`: "1.1" shown, font, colour and size read back; `headingLook.test.ts`). Not yet: the workspace's "Mycel's look" setting (numbers without styles); not looked at by eye
- [~] Images in the editor resolve to the stored picture; pasted and dropped image files stored with the page — `editor/image.ts: ImageFiles`, `usePageFiles.ts` — smoke: "Paste an image file, then drop one" — spike: `editor/images/imageFiles.ts` (the block's path read from the page's files as a `data:` URL; "Image not found: …" otherwise; `width: 50%` is a share of the column), `SourceAtom.vue`, `Editor.vue` (`onPasteFiles` at the caret, `onFileDrop` after the block under the pointer, stored by B2's `storeImages` under `assets/`). Unit-tested (`images/imageFiles.test.ts`); not driven in a window (headless runs have no data folder for page files) nor looked at by eye
- [~] Insert image dialog: page images as thumbnails, "Upload…" — `ImagePicker.vue` — arrow keys move over thumbnails (B2: built on the page-file facade and tested with injected files; the dialog and the system file dialog haven't been looked at in a window; thumbnails use the Thumbnail card's page shape)
- [~] Editor tells the engine its column width so rendered blocks fit — `useEditorWidth.ts` — math block wraps like the editor text — spike: `editor/oneColumn.ts`, `looks.ts`, `followLooks.ts`, `Editor.vue`: the column's width in points at the editor's scale (10pt steps, after 200 ms, none while hidden) goes in the editor's context; a block in a column of its page, or on text wider than the column, is cut from the document laid out again with main's set rule after the template header (`layoutRegions` on `/layout.typ`, kept while the text is the same). Unit-tested (`oneColumn.test.ts`, `looks.test.ts`). Dormant: it needs the preview's main file, `engine.previewMain` (NotNative, `NATIVE_TODO.md`); until then blocks keep the preview's crops

Front matter:
- [x] Template arguments as fields above the document (title, author, abstract, …); content fields as rich text — `FrontMatter.vue`, `ContentField.vue`, `editor/front-matter.ts` — smoke: "front matter works" (B2: window test types into a field and reads the argument back; the content field's typing isn't driven, its round trip is tested)
- [~] Line naming the template (`charged-ieee 0.1.4`), "Template options" opener — `FrontMatter.vue` — opens the options dialog (B2: the opener is pressed in a window; that it opens lane E's dialog needs the full app)
- [~] Setup lines before, between and after the template call, edited as code — `FrontMatter.vue`, `editor/slash.ts: templateSetup` — saves rewrite the preamble (B2: opens and shows the lines in a code field; an edit of them isn't window-tested)

## C: preview and panes

Preview:
- [x] Live preview beside the editor, compile 150 ms after typing; errors and warnings listed, last good pages kept — `PreviewPane.vue`, `usePreviewJump.ts` — `spike/Preview.vue` (smoke: "Type into the first paragraph and expect a recompile")
- [x] Pages drawn at the pixel width they show, only changed pages redrawn — `PreviewPane.vue` — `pages.rs` (PORT.md)
- [x] "Showing the last version that compiled" banner and errors pinned on top — `PreviewPane.vue` — break the source; message and last pages stay — `PreviewPane.vue` pins the errors and "Showing the last version that compiled" over the last pages (`preview.test.tsx`, fake engine; the real engine takes the same path)
- [~] Empty state "Rendering…" — `PreviewPane.vue` — shown before the first compile — shown until the first compile settles; seen in the second pane in `preview.test.tsx`, not asserted on its own
- [x] Click a page to select its block in the editor — `usePreviewJump.ts: jump`, `engine_jump_from_click` — smoke: "Click-to-block" — `jump.ts: click` with the real `jumpFromClick` and `serialize`, against the real editor and its bridge: a press on the second paragraph puts the caret in that block (`panes.test.tsx`; `jump.test.ts` with a fake editor)
- [x] Show the caret in the preview (Ctrl+Alt+P; View menu; palette `show-caret`) — `usePreviewJump.ts: showCaret` — centres and marks the point (smoke: "Ctrl+Alt+P marks the caret's place") — `show-caret` (`paneCommands.ts`) centres and marks the point from the real editor's `caret()`; the mark appears and fades (`panes.test.tsx`)
- [x] Preview follows the caret when it leaves view — `usePreviewJump.ts` — move the caret down; the preview scrolls — `jump.ts` with the real editor's `onCaretMove`: choosing the last heading moves the caret there and the preview scrolls to its page (`panes.test.tsx`)
- [x] Follow toggle (preview scroll follows the editor's, remembered, on by default) — `usePreviewFollow.ts`, preview strip — smoke: "strips work (… Follow on)" — the toggle is remembered (`preview.test.tsx`); with the real editor's `scroll`, `places`, `onScroll` the preview follows the editor's scroll, and doesn't with Follow off (`panes.test.tsx`)
- [~] Preview zoom: Fit or levels, buttons, Ctrl +, -, 0, Ctrl+wheel, pinch, remembered — `usePreviewZoom.ts`, `useZoom.ts`, `ZoomBar.vue` — smoke: "Zoom: the buttons step through levels" — Fit, levels, buttons and the remembered zoom are tested (`preview.test.tsx`, `real.test.tsx`, `zoom.test.ts`); the keys, Ctrl+wheel and pinch are built, not driven
- [x] Preview strip (above the pages) — `PageView.vue` — Follow left, zoom right — Follow left, zoom right (`preview.test.tsx`); the Blocks | Typst slot is lane D'"'"'s
- [~] View modes Edit, Split, Preview as a toolbar (arrow keys, Enter) — `ViewToolbar.vue`, `commands.ts: view-edit, view-split, view-preview` — smoke: "keyboard toolbar navigation works" — the header's Segmented switches the focused pane's sides and the View menu items follow (`shell.test.tsx`, `commands.test.ts`); arrow keys and Enter belong to nsh/base's ToggleGroup and aren't driven (the headless keyboard reaches only shortcuts, menus and inputs)
- [x] Mode kept per pane and across reload — `useSplitLayout.ts` — smoke: "layout survives a reload" — each pane's mode is in the stored layout; a launch shows each pane as stored, and a change is written back for that pane alone (`shell.test.tsx`)
- [~] Editor and preview divider (drag, arrow keys, Home/End, Enter or double-click resets, value text) — `PageView.vue: ResizeHandle` — smoke: "the divider between editor and preview moves" — sweep: drag tested and remembered (`shell.test.tsx`), min widths held; the nsh native handle has no keyboard, Enter or double-click reset
- [ ] With the preview hidden, full compile waits for a pause; rendered blocks still update — `PageView.vue: render` — smoke: "In edit mode … math block renders on its own"

Panes:
- [x] Two pages side by side: Ctrl+\ splits, again focuses the other pane (View menu "Two Pages Side by Side", `toggle-split`) — `useSplitLayout.ts`, `App.vue: toggleSplit` — smoke: "Ctrl+\ splits the view" — `toggle-split` opens the second pane (the page there when there is one) and, with two, moves the focus to the other (`shell.test.tsx`); closing is the pane's Close
- [~] Open to the side (header button, row menu, Ctrl-click, palette `open-to-side`, Page menu) — `App.vue: openToSide` — new pane shows the page (smoke: "Open to the side") — `open-to-side` shows the page in a second pane on an engine of its own (`preview.test.tsx`, `panes.test.tsx`); a different page than the first pane's opens in the second on its own (`Workspace.vue`, `pagesB`), built but not driven: the headless app has no data folder for Rust's pages
- [x] Pane header with title (click focuses editor) and Close — `PageView.vue` — closing one keeps the other — `PaneBar.vue` while two panes show; closing the second keeps the first, closing the first moves the second'"'"'s page in (`preview.test.tsx`)
- [~] Focused pane marked; header and dialogs act on it — `App.vue: focusedPane` — border on top — the focus follows a press or a click in a pane and the view mode acts on it (`shell.test.tsx`); the border (`border-primary`) is styled, not seen
- [x] Both panes edit one Y.Doc — `useOpenPages.ts` — smoke: "both panes edit one document" — two real editors on one page: an edit in either shows in both and is written once, not again by the other's copy (`panes.test.tsx`, `sync.ts`). Rust keeps one document per page, so the second pane mirrors the first's editor through `setBlocks` rather than holding the page itself
- [~] Pane divider: drag, arrows, remembered — `SplitDivider.vue` — smoke: "The divider moves with the keyboard" — sweep: drag tested and remembered (`shell.test.tsx`); no arrow keys on the native handle
- [~] Layout, pages and divider survive a reload — `useSplitLayout.ts` — smoke: "the layout survives a reload" — sidebar, widths, modes and focus are read back (`shell.test.tsx`, `commands.test.ts`), the panes' pages read back (`rail.test.ts`); dragging the dividers isn't driven
- [x] Narrow window shows one pane (header switches) — `PageView.vue` — smoke: "narrow screens show one pane at a time" — sweep: `shell.test.tsx` narrow window shows one pane and the Page shown switch

Document rail and files:
- [x] Rail Contents tab: headings numbered as Typst prints, indented, current one marked while scrolling — `DocumentRail.vue`, `ContentsList.vue`, `useHeadingSpy.ts` — smoke: "document rail works" — headings from the real editor's blocks, indented, the current one marked as the editor scrolls: Gamma at the end, Alpha at the top (`panes.test.tsx`); the numbers Typst prints are not shown — sweep: `numbers.test.ts` against the real engine (1, 1.1, 1.2, 2) and `panes.test.tsx` numbered rail
- [~] Click an entry: scroll, caret, mark — `ContentsList.vue` — smoke: "Clicking an entry scrolls to the heading" — an entry selects its block through the real bridge's `revealBlock`: the caret goes there, the entry is marked and the preview follows (`panes.test.tsx`); the brief highlight isn't asserted
- [~] Rail Files tab: main document, chapters in include order, other .typ, text sources, assets, package rows, "Not used" tags — `FilesList.vue` — smoke: "files rail works" — rows and "Not used" tags from the entries it is given (`outline.test.ts`, `preview.test.tsx`); each pane's files come from `listPageFiles` when its page opens (`Workspace.vue`, `pageFiles.ts`, mapping in `pageFiles.test.ts`), not driven against a real page (no data folder headless)
- [x] Unused badge "N unused" on the tab; Remove unused (N); Add files… — `DocumentRail.vue`, `FilesList.vue` — smoke: "page files in the rail work" — the badge works; Remove unused and Add files… are not built — sweep: `preview.test.tsx` Add files… (numbers a taken name, cancel changes nothing) and Remove unused (N) through `Pages.*` stand-ins
- [~] Delete a file (button or Delete key) with confirm "Deleted files can't be brought back with undo." — `FilesList.vue` — Keep or Delete — sweep: the cross asks (Keep leaves, Delete removes, 'used' warning) in `preview.test.tsx`; the Delete-key handler (`@keyDown` on the row) is not driven headless
- [~] Keyboard: arrows, Home/End walk rows — `FilesList.vue` — focus follows — sweep: Tab walks the rows; arrows and Home/End not built
- [~] Page command "Files…" focuses the rail on the shown file — `commands.ts: files` — smoke: "'Files…' in the page menu focuses the rail" — sweep: the Files… command is registered; focusing the rail on the shown file needs Workspace.vue
- [~] Rail folds to a 36px strip, remembered; tab remembered; width dragged; folded beside a narrow side; absent with nothing to show — `useRailFolded.ts`, `useRailTab.ts`, `DocumentRail.vue` — smoke: "Folding the rail is remembered" — fold, strip, remembered fold and tab, folded beside a narrow side, absent with nothing to show (`preview.test.tsx`); dragging its width is not built
- [ ] Chapter opens in the block editor with "Chapter · <path>" bar and "Back to main.typ" — `PageView.vue: chapter-bar` — smoke: "A chapter opens in the block editor"
- [ ] "Whole document" toggle stacks chapters below main.typ, "main.typ only" back — `PageView.vue: whole-bar`, `ChapterEditor.vue` — smoke: "whole document works"
- [ ] Asset view: image preview, size, download, "No preview for this kind of file." — `AssetFileView.vue` — smoke: "An image opens as a preview with a download button"
- [ ] Page files live in the page's Yjs doc, mirrored to the engine, survive reload — `usePageFiles.ts` — smoke: "page files survive a reload"
- [ ] Editor strip above the editor: Blocks | Typst switch, editor zoom — `PageView.vue` — see D
- [ ] Editor zoom: Ctrl +, -, 0 in the editor, Ctrl+wheel, 100% reset, remembered — `useEditorZoom.ts` — smoke: "Editor zoom scales the document column"

## D: source mode

- [x] Blocks | Typst switch in the editor strip; Ctrl+Alt+S; palette `toggle-source` — `SourceSwitch.vue`, `useSourceMode.ts`, `commands.ts: toggle-source` — smoke: "Blocks | Typst switch shows the source and goes back" — `spike/src/source/SourceSwitch.vue`, `command.ts`; `source.test.tsx` presses the switch and the shortcut
- [~] Source editor with line numbers, Typst highlighting, search, bracket matching, own undo, Tab indents — `SourceEditor.vue`, `source/codemirror.ts` — smoke: "the field is CodeMirror" — `spike/src/source/SourceEditor.vue` on NSH's `Editor` (`ui/CodeEditor.vue`): line numbers, Typst's own highlighting (`engine.highlight` as decorations; `text.test.ts`), brackets, own undo, Tab indents two spaces; a preview click puts its caret at the clicked place (`jump.ts: source`; `jump.test.ts`). Missing: there is no find bar (the `Editor`'s `search` prop is the app's to drive); colours not checked by eye
- [x] Compile as typed; after a pause the changed blocks are replaced; caret stays — `useSourceMode.ts`, `source/sync.ts` — type in source, preview and blocks follow (smoke: "The live update leaves the caret where it was") — `spike/src/source/sync.ts`, `sourceMode.ts` (the preview compiles the typed text; 500 ms after typing the changed top-level blocks are replaced in one transaction; the text is never rewritten); `sync.test.ts`, `sourceMode.test.ts`, `source.test.tsx`
- [x] Errors underlined with a lint gutter — `SourceEditor.vue: lintGutter` — error shows at the right place — the preview's problems in `/doc.typ` as the `Editor`'s `diagnostics`, plus a gutter mark per line (`SourceEditor.vue`); `text.test.ts`, `sourceMode.test.ts` compile a broken page
- [~] Edits from another pane reach the open source editor — `SourceEditor.vue: applyEdit` — second pane typing shows in source — `sourceMode.ts: changedElsewhere` (any transaction without source mode's meta: block-editor undo, another pane) applies the one changed stretch through `EditorRef.edit`; `sourceMode.test.ts`. Both panes have source mode (pane b once the page is opened to the side). Such an edit enters the source editor's undo (the web app kept it out; `Editor` has no such option)
- [~] Math and raw Typst atoms edited as source — `editor/source-view.ts` — block atoms (math, raw Typst, call, image) edit in `spike/src/source/SourceField.vue` (a code field); inline math and inline Typst keep their `Input`
- [~] Source fields: highlight, inline field flows in the line, long source scrolls (~20 lines), Tab indents two spaces, visible caret — `source/field.ts: codeMirrorFields` — smoke: "long source scrolls inside its field" — `SourceField.vue`: highlighted as the page (math as math) by `engine.highlight`, grows to 20 rows then scrolls, Tab indents two spaces, Escape and Ctrl+Enter (Enter in a one-line call) return to the editor. Inline fields aren't code fields (an `Editor` doesn't flow in a line of text); not checked by eye
- [ ] A rendered call edits as source: becomes a raw block, render stays above, live updates, Escape restores — `editor/function-view.ts`, `source-view.ts` — smoke: "rendered calls edit as source"
- [ ] Clicking a rendered `#table(..)` opens it as a table block, or as source when it can't be held — `editor/table.ts` — see B Table
- [ ] Text files of the page (.bib, data, .typ not included) as plain text bound to a Y.Text; edits merge — `SourceFileView.vue` — smoke: "source files work"
- [ ] Bibliography entries list beside a .bib ("N entries", key, text, "No entries yet.") — `SourceFileView.vue`, `editor/bibtex.ts` — typing adds one; rail count follows
- [~] Source mode applies to block documents only (main or a chapter), not text or asset files — `PageView.vue: sourceShown` — switch disabled on a .bib — the switch is dimmed without an editable block document (a page still being checked, or read-only); text and asset files don't open in the spike yet

## E: library, settings and chrome

Header and window:
- [ ] Header: sidebar button, breadcrumbs (ancestors open on click), page title or "Untitled" — `AppHeader.vue` — click an ancestor to open it
- [ ] Star toggle next to the title — `AppHeader.vue`, `commands.ts: star` — toggles, tooltip "Add to starred"
- [~] File badge: name, folder, dirty dot, tooltip with "(unsaved changes, Ctrl+S saves)" — `AppHeader.vue` — spike's file bar shows a title with a dot, no folder
- [ ] Rename the open file inline (stem edited, extension kept, name check) — `AppHeader.vue: finishRename`, `useDesktop.ts: renameFile` — Enter renames, Esc cancels, "Renamed to <name>"
- [ ] Status line ("Compiled in N ms", "Compiling…" after 300 ms); "N errors" chip jumps to the first error — `AppHeader.vue`, `useEngineClient.ts` — a failed compile shows the chip
- [ ] Offline badge — `AppHeader.vue`, `useOnline.ts` — shown without network
- [ ] Window title follows the page or file — `useDesktop.ts: setWindowTitle` — title bar changes on open
- [~] Title with a dot while dirty, Save button — `spike/src/files/FileBar.vue` — done for the one open file
- [x] Page actions menu "Page actions" (⋯): Template options…, Files…, Export…, Export to folder…, Delete page… — `commands.ts: PAGE_MENU` — smoke: "menus work (page menu: 5 commands in 3 groups)" — sweep: `shell.test.tsx` Page actions menu: groups and enabled-only file commands
- [ ] Open-file actions menu: Template options…, Files…, Save to file, Export…, Show in folder, Copy into workspace, Close file — `commands.ts: FILE_MENU` — shown for a file page
- [x] Open to the side button in the header — `AppHeader.vue` — see C — sweep: `shell.test.tsx` Open to the side button
- [ ] View toolbar in the header (Edit, Split, Preview) — `ViewToolbar.vue` — see C

Native menu bar (`tauri/menu.rs`):
- [~] File: Open… Ctrl+O, Open Recent, Save Ctrl+S, Save As… Ctrl+Shift+S — `menu.rs: build` — done in `spike/src/files/FileBar.vue` via `Menu.setApplicationMenu`
- [~] File: New Page Ctrl+N, New Folder, New from Template…, Import…, Library…, Export…, Close Window Ctrl+W, Quit Ctrl+Q (macOS: system close/quit) — `menu.rs: build` — menu items in `menu.rs` order and groups, dimmed until a lane registers them; Library, Export…, Close Window and Quit run (dialogs lane); New Page, New Folder, Import… wait for the pages and files lanes, New from Template… for a page creator (`useTemplateSink`)
- [~] Edit: Undo, Redo, Settings…; macOS Cut, Copy, Paste, Select All — `menu.rs: build` — Undo, Redo (dimmed until the editor lane registers them) and Settings… (Ctrl+, opens it); macOS's own Cut, Copy, Paste, Select All are not added
- [~] View: Editor Only, Editor and Preview, Preview Only, Toggle Sidebar, Show Caret in Preview, Two Pages Side by Side, Hide Menu Bar Ctrl+M (not macOS) — `menu.rs: build` — every item is in the menu; Hide Menu Bar (Ctrl+M, not macOS) works; the view items are the shell's
- [~] Page: Template Options…, Files…, Open to the Side, Star or Unstar, Delete Page… — `menu.rs: build` — every item is in the menu, dimmed until the pages and editor lanes register them; Template Options… opens once the editor lane gives its `useTemplateOptions` source
- [~] Help: Keyboard Shortcuts, Check for Updates…, About — `menu.rs: build` — Keyboard Shortcuts and About open (palette path tested); Check for Updates… opens the dialog, its answer needs `checkUpdate` from lane R
- [~] Hidden menu bar: Alt shows it once, Ctrl+M restores; shortcuts keep working while hidden; "Menu bar hidden. Alt shows it once, Ctrl+M brings it back." — `useMenuBar.ts`, `menu.rs: forward` — Hide Menu Bar uses `Menu.setMenuBar("autoHide")` and is remembered, Ctrl+M restores, the notice shows; Alt can't be bound alone, so Alt-peek is the platform's own autoHide, not tested

Command palette and shortcuts:
- [~] Command palette (Ctrl+P): search commands and (once typed) pages, all words must match, arrows, Ctrl+Home/End, Enter, Esc, "Nothing matches." — `CommandPalette.vue`, `commands.ts: PALETTE` — smoke: "command palette works" — sweep: search, arrows, Enter, Esc already tested; Ctrl+Home/End not delivered by the headless keyboard
- [~] Palette commands, in order: `view-edit`, `view-split`, `view-preview`, `toggle-source`, `show-caret`, `toggle-sidebar`, `toggle-split`, `open-to-side`, `new-page`, `new-folder`, `new-from-template`, `template-options`, `files`, `export-pdf`, `export-html`, `export-typst`, `export-mycel`, `export`, `export-to-folder`, `save`, `save-as`, `star`, `show-in-folder`, `copy-into-workspace`, `close-file`, `library`, `fonts`, `plugins`, `settings`, `shortcuts`, `show-menu-bar`, `check-updates`, `about`, `delete` — `commands.ts: PALETTE` — the palette lists `PALETTE` in order (`commands.test.ts`), only commands registered and enabled; each other lane's commands appear when it registers them
- [x] Keyboard shortcuts dialog (Ctrl+/): Formatting, Blocks, Editing, Typing like Typst, App, Files (desktop), Menu bar (desktop) — `ShortcutsDialog.vue` — tested: opens from the palette; the groups are main's (`dialogs.test.ts`)
- [ ] App shortcuts: Ctrl+P palette, Ctrl+Alt+B sidebar, Ctrl+\ split, Ctrl+Alt+P caret, Ctrl+Alt+S source, Ctrl+, settings, Ctrl+/ shortcuts, Ctrl+N, Ctrl+O, Ctrl+S, Ctrl+Shift+S, Ctrl+W, Ctrl+Q, Ctrl+M — `App.vue: onKeydown`, `menu.rs` — each fires (Ctrl+O, Ctrl+S, Ctrl+Shift+S done in spike)

Dialogs:
- [x] Settings (Ctrl+,): theme list by family (Mycel Light/Dark, Catppuccin Latte, Frappé, Macchiato, Mocha), "Match system" with a theme for light and dark, "Dim preview pages in dark themes" slider (Off to 50%) — `SettingsDialog.vue`, `useTheme.ts`, `themes.ts` — tested: Ctrl+, opens it, a theme is chosen and remembered, Match system shows the light and dark picks; the dim slider is built, its drag is not tested
- [~] Theme tokens and Mycel's colours — `themes/*.json` — spike has Mycel's colours in `theme.json` (`5682767`)
- [~] Export dialog: PDF, Mycel document (.mycel), Web page (.html), Typst source (.typ or .zip), remembers last — `ExportDialog.vue`, `commands.ts: export` — PDF, .mycel, HTML and .typ, last choice remembered (tested); the .typ is never a .zip (no page files yet) — sweep: PDF, HTML, .mycel and .typ exported by real Rust calls (`exports.test.tsx`); .typ as .zip for a page with files needs `ExportTarget.files` from Workspace.vue
- [x] Export commands: `export-pdf` (file named after the page, "Exported PDF"), `export-html`, `export-typst` (.zip when the page has files), `export-mycel` (with thumbnail) — `App.vue: onMenuCommand` — `export-pdf`, `export-html`, `export-typst`, `export-mycel` read the shown document and save through `saveBytesDialog` with a toast; not run against the native engine (stubs); no .zip, no thumbnail — sweep: `exports.test.tsx` palette export command, cancelling the save says nothing
- [x] Open and save `.mycel` (zip of main.typ, files, packages, mycel.json, thumbnail) — `utils/exportBundle` — PORT.md `bundle.rs`; GTK check with a bundled image and package
- [~] New from template gallery: search, My templates, Typst Universe list ("Showing N of M"), thumbnails, offline copy note, Close — `TemplateGallery.vue`, `useTemplateCatalog.ts` — built (search, My templates, Typst Universe list, cards, offline note); not driven in a test, needs `templateCatalog` from lane R and a page creator — sweep: gallery search, My templates, dedupe, card starts a page tested with a catalog stand-in; the live Universe list needs a real window
- [x] "Which template?" starter chooser for packages with several starters — `StarterDialog.vue` — built (`StarterDialog.vue`, asked by `startFromTemplate`); not driven in a test — sweep: `libraryDialogs.test.tsx` Cancel and Create page
- [~] Template options dialog: named parameters from the signature, text (Typst markup) or code, defaults shown, empty uses default, "no named options", page with its own layout — `TemplateOptions.vue`, `useTemplateState.ts` — the form model is unit-tested (`library.test.ts`); the dialog is built, not driven, and needs the editor lane's `useTemplateOptions`
- [~] Library dialog, tabs Templates, Fonts, Plugins (arrow keys, Home/End, last tab remembered) — `LibraryDialog.vue` — built (Templates, Fonts, Plugins tabs, last tab remembered); the panels need lane R's library functions, not driven in a test — sweep: tabs and last-used tab tested (fixed: Library opened on Templates every time); arrow keys and Home/End not driven
- [x] Library Templates: Upload folder…, Upload .zip…, "No templates of your own yet.", list with Remove — `TemplatesPanel.vue`, `useLibrary.ts` — built; Upload folder… uses the new stub `addLibraryFolder`; not driven in a test — sweep: `libraryDialogs.test.tsx` upload zip, folder, broken package
- [x] Library Fonts: add font files, list, Remove, "This page asks for X, which isn't available." — `FontsPanel.vue` — built, with the missing-fonts line; not driven in a test — sweep: `libraryDialogs.test.tsx` add, left-out files, broken font, remove
- [~] Library Plugins: built-in listed ("Comes with Mycel"), installed removable, install from Universe or library after a review (hosts, commands), sites pages may fetch from with "Stop allowing" — `PluginsPanel.vue`, `usePlugins.ts` — built (built-in, installed, review before install, allowed sites); not driven in a test — sweep: built-in review, install and remove tested with real manifests; install from Universe needs a network
- [ ] Workspace dialog — see A
- [~] Confirm dialogs (safe action focused, Esc cancels) and three-way choose — `ConfirmDialog.vue`, `AppDialogs.vue: askDialog` — `PromptDialog.vue` with `confirm`, `choose` and `inform` (safe action first, Esc cancels): the unsaved-changes question is tested, the rest follow the same dialog
- [~] "File changed on disk" with Load theirs / Keep mine, "<name> changed on disk since Mycel last saved it. Overwrite it with this page?" — `useDesktop.ts` — a notice bar with Load theirs / Keep mine, for the opened document and for an open file's page (`linked.ts`); a bar, not a dialog. Keep mine writes at once (main's Cancel only lets the next save overwrite)
- [ ] "Files changed on disk" prompt for chapters and other files — `useDesktop.ts: writeFiles` — save with a changed chapter asks
- [~] "Unsaved changes" on window close and before update restart — `useDesktop.ts: confirmUnsaved` — `useUnsavedGuard` and `guarded` ask before Close, Quit and update restart; tested through the close button; the files lane's `doc.dirty` is wired in `Workspace.vue`
- [x] Update notice: "Mycel x is available.", Update and restart, Later; downloading and installing phases — `UpdateNotice.vue`, `useAppUpdate.ts` — built (`UpdateNotice.vue`, `updates.ts`: later, downloading, installing); not tested, needs lane R's updater — sweep: `updates.test.tsx` notes, Later, download then restart, failed download shown, Download opens the page for an update the app can't install (fixed)
- [x] Check for updates: "Mycel x is the latest version." or error — `useAppUpdate.ts` — built (`UpdateDialog.vue`: checking, latest, failed, available); not tested — sweep: `updates.test.tsx` latest, unreachable feed

Notices and feedback:
- [x] Blocked host prompt: "A page wants to fetch data from <host>. Allow it for this workspace?" Allow / dismiss — `BlockedHostPrompt.vue` — `BlockedHostPrompt.vue` shows the first refused host; it reads `setBlockedHosts`, which the preview lane calls from `Compiled.blocked`; not tested — sweep: `libraryDialogs.test.tsx` Allow and Not now
- [x] Missing fonts notice with "Add font…" and dismiss — `MissingFontsNotice.vue` — `MissingFontsNotice.vue` with Add font… and Dismiss; it reads `setMissingFonts`, which the preview lane calls; not tested — sweep: `libraryDialogs.test.tsx` Add font… opens the Fonts tab
- [~] Toasts at the top, tap to dismiss, errors last twice as long — `ToastStack.vue`, `useToasts.ts` — tested: a toast appears and Escape dismisses it; errors last twice as long; tap to dismiss is not there (the stack takes swipe and Escape) — sweep: tap to dismiss tested (`dialogs.test.tsx`); the doubled error time not asserted
- [ ] Announcer live region for messages worth hearing — `useAnnouncer.ts` — screen reader reads moves and exports
- [ ] Keyboard toolbar navigation (roving tabindex) — `useRovingToolbar.ts` — smoke: "keyboard toolbar navigation works"
- [ ] Action menus (⋯): keyboard open, arrows, Escape; right-click opens at the pointer — `ActionMenu.vue` — focus moves into the menu on keyboard open
- [ ] Dark and light themes follow the system by default — `useTheme.ts` — smoke: "Dark mode: the app adapts, the paper stays light"

## P: platform (packaging, updater, CI)

- [~] Installers per OS: Linux deb, rpm, AppImage; Windows installer; macOS app and dmg; name Mycel, id `dev.getmycel.mycel`, version from one source, icons, category Productivity — `src-tauri/tauri.conf.json: bundle` — install and launch on each OS (Linux: AppImage, deb, rpm and the update archive build with `nsh-vue package`, and the runner starts; id is `dev.getmycel.mycelnsh` by decision, version from `nsh.json`, category Office; flatpak manifest only, no `flatpak-builder` here; Windows and macOS steps are in README, not run)
- [x] Window defaults: 1280x800, title "Mycel", resizable — `tauri.conf.json: app.windows` — first launch size (`nsh.json` `window` and `App.tsx`: 1280x800, minimum 720x480; the packaged window opened, its pixel size not measured)
- [~] File associations: `.typ` (Typst document, `text/vnd.typst`) and `.mycel` (`application/vnd.mycel+zip`); `Exec ... %F`, `StartupWMClass=Mycel` — `tauri.conf.json: fileAssociations`, `linux/mycel.desktop`, `linux/mycel-mime.xml` — double-click a .typ in the file manager opens Mycel (`nsh.json` `fileTypes` and `singleInstance`: the desktop entry has `MimeType` for both types, `Exec=Mycel %U`, `StartupWMClass` the app id, and a second launch exits at once and reaches the running app; `src/files/outside.ts` hands `openFiles` and `secondInstance` files to `files.openPath` then a linked page, but `openPath` is lane R's stub; `.mycel` has no MIME definition, nsh ships no extra files, see README)
- [~] Linux Wayland app id and X11 class `Mycel` match the desktop entry — `lib.rs: glib::set_prgname` — window shows Mycel's icon (the app id `dev.getmycel.mycelnsh` is the GApplication id, seen on the session bus, and the desktop entry's name and `StartupWMClass`; the icon was not checked from an installed package)
- [ ] Thumbnailer for `.mycel` in KDE and GNOME file managers — `linux/mycel.thumbnailer`, `thumbnail.rs` — Dolphin shows page 1 (needs the `--thumbnail` mode, see R) (nsh packages ship no extra files such as `mycel.thumbnailer`, so this also needs nsh support or a post-install step)
- [~] Updater: signed check against `releases/latest/download/latest.json`, quiet check shortly after start, manual check, download, unsaved prompt, install, restart; refused outside an installed build ("updates only work in an installed build") — `update.rs`, `tauri.conf.json: plugins.updater`, `useAppUpdate.ts` — publish a newer draft release, installed app offers it (`nsh.json` `updater`: the `nsh-channel` feed and the public key; a packaged 0.1.0 with a local feed fetched and verified a signed 0.1.1 manifest and showed the notice and "Update and restart"; download, install and restart not exercised, and `nsh/updater` has no "installed build only" message of its own, it returns null in development)
- [x] Updater key and secrets (`~/.tauri/mycel.key`, `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)`) — `desktop-release.yml` — decided: NSH has its own, `~/.nsh/mycel-nsh.secret` (no password, `nsh keygen`), public half in `nsh.json`; the repo secret `NSH_UPDATE_KEY` is for the maintainer to set
- [~] Release workflow for NSH: `v*` tag builds Linux, macOS arm64, macOS x64, Windows into a draft release; tag must match the version — `.github/workflows/desktop-release.yml` — tag a test version, draft has every bundle and `latest.json` (`.github/workflows/nsh-release.yml`: tag `nsh-v*`, Linux AppImage, deb, rpm and update archive, signed manifest, draft prerelease; macOS and Windows jobs are TODO; `promote` by hand copies the feed to `nsh-channel`; not run on GitHub)
- [~] CI: required checks "Rust (clippy + tests)" and "Web (types, tests, e2e)" have an NSH counterpart (`nsh-vue check`, `nsh-vue test`) — `.github/workflows/ci.yml` — a PR touching the spike runs it (job "NSH app (check + tests)" in `ci.yml`, nsh v0.8.1 and nsh-vue v0.1.3 pinned, not a required check, runs on every PR rather than only spike changes; not run on GitHub)
- [~] Tests: a headless app test, schema round trip, Yjs parity against yjs — `spike/App.test.tsx`, `src/editor/schema.test.ts`, `parity/parity.ts` — no NSH counterpart of the smoke steps above
- [ ] Runtime fonts the web app ships (Inter for the default template, TeX Gyre Termes and the font store) — `bun run fonts`, `web/document-fonts.ts` — a page with the default template renders in Inter, charged-ieee in TeX Gyre Termes (smoke: "charged-ieee names TeX Gyre Termes")
- [ ] App data folder compatible with the Tauri app, old identifier folders moved — `tauri/migrate.rs`, `workspace.rs` — decide shared or copied (see ambiguities)
- [ ] Version shown in the sidebar footer and About — `SidebarFooter.vue`, `__APP_VERSION__` — "Mycel" tooltip shows the version
