# Porting Mycel's Tauri app to NSH

The NSH app keeps Mycel's Rust and rewrites its UI:

- **Rust** (`ext/mycel-native`, an nshm of the app's own): `mycel-world` and `mycel-doc-model` by path, as the Tauri app's
  `src-tauri` uses them. TSX imports its modules from `mycel-native`; their types are generated into `.nsh/types`.
- **UI**: `.vue` files compiled by [nsh-vue](https://github.com/Snoozyman/nsh-vue), on NSH's own elements. The web app's
  `.vue` files are for the DOM, so they are rewritten, not copied; pure TS (types, utils) can be copied.
- **Editor**: NSH's `RichEditor` (a Rust port of ProseMirror with Tiptap's extension API) with Mycel's schema
  (`src/editor/schema.ts`), mirroring `packages/editor`. Mycel's document JSON goes in and out unchanged.

Run everything through nsh-vue (it compiles the `.vue` files first, `App.vue` into NSH's entry `App.tsx`): `nsh-vue dev`, `nsh-vue check`,
`nsh-vue test`. It needs nsh-vue 0.4.1 or later: `cargo install --locked --git https://github.com/Snoozyman/nsh-vue --tag v0.4.1 nsh-vue`.

## Done

- [x] Engine in Rust: `Typst.compile(engine, source, width)` on a blocking thread, an engine per id, system fonts; pages as
  PNG `data:` URIs for `<Image>` (`src/preview/PreviewPane.vue`, compiled 150 ms after the last change; errors listed under it).
- [x] Pages drawn in Rust (`pages.rs`, `typst-render`) exactly as many pixels wide as they show (`onLayout` width ×
      `pixelRatio()`), so `Image` never scales them: sharper than the SVG pages were, and SVG images in a page draw.
      Each page is drawn once per page key and width; typing redraws the changed page only (`set_reuse_pages` skips
      the SVG of the others).
- [x] Blocks ↔ Typst: `Typst.toBlocks` / `Typst.toTypst` (`mycel-doc-model`).
- [x] Editor schema: every node, mark and attribute `mycel-doc-model` writes. `src/editor/schema.test.ts` takes
  Mycel's sample documents through the editor and back unchanged (and fails without the block attributes).
- [x] Editor beside the preview, from the sample page; typing updates the preview (checked in a GTK window).
- [x] Requests (`settle.rs`, the web app's settle loop): Typst Universe packages (kept for the run), `request()`s to
      the hosts the built-in plugins allow, others refused and listed under the preview; a package that can't be had
      is an error saying why. The headless runner has no network: downloads are checked in a window.
- [x] The preview's main file (`preview.rs`, the web app's `previewMain`): Mycel's default template unless the page
      has its own or sets up its layout, and task items as checkboxes; the page is `/doc.typ`.
- [x] Task checkboxes in the editor.
- [x] A call without a body is a `functionCall` atom in the editor (`editor_doc.rs` maps it in and out), shown as
      `#repo-card("typst/typst")`.
- [x] Math, Typst and call atoms: selected, an input of their source; each edit is an attribute change (undoable)
      and recompiles. A call applies only while it reads as one call.

- [x] Files (`ext/mycel-native/src/files.rs`, the Tauri app's `files.rs`, `recent.rs` and `watch.rs` without the page
      store): open with the system dialog or from the recent list, save (atomic; refused when the file changed on disk
      since Mycel read or wrote it, unless forced), save as, the recent list (10, in the app's data folder), and a
      watcher on the file's folder (debounced, compared by bytes, so Mycel's own saves don't count). The UI never
      names a path: Rust only reads and writes files it opened. `Files.load` gives the preview's engine the files in the
      document's folder that the page refers to (followed through `#include`s), at `/` + their path.
- [x] The file bar (`src/files/`): the application menu (`nsh/desktop`'s `Menu.setApplicationMenu`, drawn by `MenuBar`
      on Windows and Linux, macOS's own menu bar there) with File (Open, Open Recent, Save, Save As), the title with a dot while dirty,
      Save, and Ctrl+O / Ctrl+S / Ctrl+Shift+S as the menu items' shortcuts, all calling one set of commands (`document.ts`). An outside change
      reloads a clean document and asks about a dirty one (Load theirs / Keep mine). Checked in a GTK window driven by
      `nsh test App.tsx --attach`: open from the recent list, an included file and a PNG in the preview, save, a
      rename-over reload, the conflict notice and Keep mine overwriting.
- [x] Images are block atoms (`MycelImage`, as the web app's; StarterKit's image is inline only), shown by their path.
- [x] `.mycel` files (`ext/mycel-native/src/bundle.rs`, the web app's `exportBundle` / `unpackBundle`, so each app
      opens the other's): a zip of `main.typ`, the page's files, the packages it uses under
      `packages/<ns>/<name>/<ver>/`, `mycel.json` and `.mycel/thumbnail.png` (page 1, 512 px, stored). Opening one keeps
      its files in memory and gives them to the engine; saving packs them again with the last compile's packages and a
      fresh thumbnail. Save As picks the format by the name's extension (a new page defaults to `.mycel`); a `.typ`
      saved as `.mycel` takes its referenced files along, a `.mycel` saved as `.typ` leaves its files beside it
      (never replacing one). Checked in GTK: a `.mycel` from the recent list with a bundled image, edited and saved;
      a page importing `@preview/oxifmt:0.2.1` saved with the package bundled.
- [x] The workspace's pages, as the web and desktop apps keep them (`packages/store`'s Yjs documents): `ydoc.rs` reads
      a page's fragment as y-tiptap does and writes the editor's document back as `updateYFragment` does (marks as
      attributes, `code` as an overlapping mark with y-tiptap's hashed name); `store.rs` keeps the Tauri app's SQLite
      layout (updates, compaction after 64, assets); `workspace.rs` opens `mycel.sqlite` in this app's data folder,
      seeded once as a copy of the desktop app's (never written to). The sidebar (`src/pages/`) lists the tree's
      pages and folders; a page opens read-only and takes edits only once Rust checked that the editor's document
      writes back as no change (`Pages.check`), so nothing the editor can't show is written away. Edits become Yjs
      updates 300 ms after typing stops, and the index's title and `updatedAt` follow (title from the first heading
      while it is automatic). Opens run one at a time, the last pressed winning. Checked: `parity/parity.ts` reads
      what Rust wrote with `yjs` and `@tiptap/y-tiptap` (16 of 16 on a copy of a real workspace: same blocks, no
      update for an unchanged page, edits read back as made); in GTK, every page opens writable, an edit is read back
      by yjs with the tree's title following, and quick presses end on the last page.

## Next

- [ ] Packages on disk, so they survive a restart (the web app keeps them in the Cache API); the font store for fonts a
      document names; granting hosts per workspace.
- [ ] `functionBlock` with a body: no header with its name and arguments, as NSH node views render atoms only.
- [ ] Atoms: Escape leaves the input showing while the node stays selected; math rendered in the editor
      (`render_snippet`); a Rust `parseCall` instead of JSON in TS.
- [ ] Files: projects (`project.rs`), PDF export (`export.rs`).
- [ ] The workspace: creating, renaming, moving and deleting pages; a page's library packages (`@local/...`) and
      fonts, so the thesis compiles; a template's own title for the automatic title; panes, menus (`menu.rs`),
      templates gallery, toolbar and `/` and `#` menus; another app's edits to the same database while open.
- [ ] Files: `Files.load` runs on open and save only, so a reference typed into the page shows once saved;
      opening a file given on the command line.
- [ ] Images in the editor show their path, not the picture.
- [ ] `.mycel`: entries are dated 1980 (the zip crate's default without its `time` feature); a file manager
      thumbnailer for `.mycel`; adding a file (an image) to an open `.mycel` page.

## nsh-vue changes this needed

- A component's listener props are now its declared events (`onChange` of `defineEmits<{ change: [s: string] }>()`),
  not an index signature, so a `.vue` component fits `(props: P) => JSX.Element` (a `RichEditor` node view).
- Gaps noticed, not changed yet: `vue` resolves only in `.vue` files (a `.ts` composable imports `nsh-vue`).
- Since nsh-vue 0.4.1, `:key` outside `v-for` makes an element again (it replaced the one-item `v-for`s), and
  `v-if="name"` narrows `name` in its branch (only a condition that is one name: a longer one still needs a `computed`).
