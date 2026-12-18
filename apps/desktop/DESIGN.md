# Design: Mycel on NSH

The design standards of the NSH port: the targets, the theme tokens, the size and type scale,
the motion tokens, the `ui` layer and the shell's motion inventory. It follows NSH's Design
Guides and keeps the look of the desktop app on `main` (`apps/web`). Features are built from
`src/ui/` and `src/shell/` only, never from `nsh/base` controls styled in place.

## Targets

- **Desktop first:** Linux, Windows, macOS. Pointer and keyboard, compact controls, the application
  menu in the system's bar on macOS and drawn in the header (`AppMenuBar`) elsewhere.
- **Mobile later.** The shell hides nothing by breakpoint, so the headless tests (phone width by
  default) still see the whole window. Below 800pt (main's shell breakpoint) it rearranges, as main
  does: the sidebar stacks above the workspace (two fifths of the height), and two panes become one
  with a switch. Mobile's 44pt targets, sheets and back navigation come with their own lane.

## Theme tokens

Colours come only from tokens. The six theme files at the repository root (`themes/*/*.json`,
the web app's) are mapped onto NSH's token names in one place, `src/shell/themes.ts`
(`nshColors`). `theme.json` is the build-time theme (Mycel Light and Mycel Dark), generated from
the same mapping; a test keeps the two equal.

| NSH token | From the theme file | Used for |
| --- | --- | --- |
| `background` / `foreground` | `bg` / `text` | the window, body text |
| `card`, `popover`, `secondary` (+ `-foreground`) | `surface` / `text` | strips, buttons, menus, dialogs |
| `muted` | `text` 6% over `bg` | notices, the preview's backdrop, a switch's track |
| `muted-foreground` | `muted` | secondary text, idle icons |
| `accent` (+ `-foreground`) | `accent` 12% over `surface` | menu rows under the pointer or the keyboard |
| `primary` / `primary-foreground` | `accent` / `on-accent` | the default commit, the focused pane's mark, a switch that is on |
| `destructive` / `destructive-foreground` | `danger` / `on-accent` | danger buttons, errors |
| `border`, `input` | `border` | hairlines, fields |
| `ring` | `accent` | the keyboard's focus ring, resize handles under the pointer |
| `sidebar`, `sidebar-*` | `bg`, `accent` 16% over `surface`, ... | the sidebar |
| `warn`, `disk`, `code`, `syntax-*` | the same names | read-only and disk notices, code, highlighting |

Every role is emitted for every theme, because `setTheme` drops roles a theme leaves out.

**Applying a theme** (`src/shell/theme.ts`): one theme (`setTheme(t, t)` with its own scheme) or
*Match system* (a light and a dark pick: `setTheme(light, dark)` and `setColorScheme("system")`).
The choice is stored under the web app's key and format, `mycel:theme`. API: `startTheme()`
(once, in `App.tsx`), `themeChoice`, `currentTheme`, `chooseTheme(partial)`, `THEMES`.

## Radius, size and type

- **Radius:** `--radius-sm` 4pt (small controls, menu rows, tooltips), `--radius` 6pt (controls),
  `--radius-lg` 8pt (popups, dialogs, framed areas). Pills (`rounded-full`) only for chips and switches.
- **Size scale:** `sm` 24pt (in 32pt strips), `md` 32pt (bars, dialogs, forms). Icon buttons are
  squares of the same heights. The header is 44pt; strips are 32pt.
- **Type:** `text-sm` (14) for labels and body, `text-xs` (12) for small controls, chips, help and
  shortcuts, `text-base` semibold for dialog titles. The document's title is semibold so it doesn't
  read as one of the menus beside it.
- **Icons:** one SVG family (`src/ui/icons.ts`, a 1.7 stroke on a 24 grid; dot glyphs at 3), tinted with a token through
  `Icon`; never text glyphs.

## Motion tokens

Defined in `src/ui/motion.ts`; nothing else writes a duration.

| Token | Duration | Easing | For |
| --- | --- | --- | --- |
| `instant` | 120ms | ease-out | hover washes, colour changes, tooltips |
| `fast` | 180ms | `cubic-bezier(0.22,1,0.36,1)` (settle) | presses (scale 0.97, icon buttons 0.95), a switch's thumb |
| `base` | 240ms | ease-in-out | a selection sliding, panels moving (`LayoutAnimation`), popups leaving (ease-in) |
| `slow` | 360ms | ease-out | popups growing out of their trigger (from 0.97, 4pt toward it) |

Reduced motion: each class string carries its `motion-reduce:` reset; `glideNextLayout()` does
nothing; `Dialog` switches its fade to `none`.

## The `ui` layer

Each control wraps its `nsh/base` counterpart and takes variants, sizes, states and slots, never
colours or radii.

| Control | Wraps | Notes |
| --- | --- | --- |
| `Button` | `Button` | `variant` primary (the default commit only), secondary, outline, ghost, danger; `size`; `icon`; `tooltip` + `shortcut` |
| `IconButton` | `Button` | ghost; its label is its tooltip and accessible name |
| `Chip` | `View` | neutral, accent, warn, danger |
| `Strip` | `View` | a pane side's 32pt bar: default slot at the start, `end` slot |
| `Segmented` | `ToggleGroup` + `Toggle` | one sliding selection; `v-model`; `disabled` dims it |
| `CodeEditor` | `Editor` | `variant` page (line numbers, active line) or field (grows to `maxRows`); the app's highlighting as `decorations`, the built-in grammar off; hands out its `EditorRef` on `ready` |
| `ActionMenu` | `Menu` + `Submenu` | an anchored dropdown; `row`: the trigger is a sidebar row (`NavRow`'s look), as Import…. The Design Guides want `Menu` here, not `MenuButton` / `Menu.popup` |
| `ContextMenu` | `ContextMenu` | `popupMenu()` (`menu.ts`) for the platform's own menu |
| `Dialog` | `Dialog` | `v-model:open`, default and `footer` slots |
| `TextField` | `Input` | label, help or error under it; `disabled` makes it read-only (`Input` has no disabled state) |
| `Switch` | `Switch` | track and thumb styled through `trackClass` / `thumbClass` |
| `Tooltip` | `Tooltip` | for an element's `tooltip` slot |
| `EmptyState` | `View` | icon, title, description, `actions` slot |
| `AppMenuBar` | `MenuBar` | the application menu drawn in the header (not on macOS) |
| `NavRow` | `Button` | a sidebar row: optional disclosure, icon, label, `end` slot; current, drop-inside and dragging states; reports a side-click |
| `InlineInput` | `Input` | a rename field in place of a label: selects its text, Enter commits, Escape cancels |

`src/ui/gallery/` shows them all; `gallery.test.tsx` presses each.

## Shell: motion inventory

Every state change of the window frame, its tool and tokens. "Tested" means a headless test drives
the change and checks the result; the motion itself was not watched (see the last column).

| Change | Tool, tokens | Reduced motion | Checked |
| --- | --- | --- | --- |
| Sidebar hides or shows (header, `mod+alt+b`, View menu) | `LayoutAnimation` via `glideNextLayout()`, `base`, easeInEaseOut | instant | tested; motion not watched |
| Second pane opens or closes (header, `mod+\`, View menu) | `LayoutAnimation`, `base` | instant | tested; motion not watched |
| View mode (Editor / Both / Preview) | `LayoutAnimation`, `base`, for the sides; the segmented selection slides (`SLIDE`, `base`, ease-in-out) | instant | tested; motion not watched |
| The window crosses 800pt: the sidebar moves above the workspace or back beside it | instant: the window's own resize, not something the user did in the app | — | tested |
| Dragging a resize handle | none: the panels follow the pointer. The handle washes to `ring` and thickens (`instant`) | no wash | not tested (drag) |
| The focused pane changes (a touch in it) | its top mark's colour washes (`instant`) | instant | tested |
| Header buttons | wash `instant`; press scale 0.95 (icon) or 0.97 at `fast` on the settle curve | no scale | screenshots |
| Menu bar menus, action menus, context menus | grow from the trigger (`slow`, ease-out, from 0.97 and 4pt), leave at `base` ease-in | instant | tested (open, choose); screenshots |
| Tooltips | fade `instant` | instant | not tested |
| Dialog | `fade` | `none` | tested (open, close) |
| Switch | thumb slides at `fast`, track colour at `fast` | instant | tested; screenshots |
| A file notice or the read-only notice appears | instant: neither is something the user just did | — | tested (existing) |
| Theme changes (Settings, the system's appearance) | instant swap of every token, as the system's own switch | — | tested |

## Dialogs and library: motion inventory

The dialogs, toasts and the library (`src/dialogs/`, `src/library/`). "Tested" means a headless
test drives the change; the motion itself was not watched.

| Change | Tool, tokens | Reduced motion | Checked |
| --- | --- | --- | --- |
| Any dialog opens or closes (palette, Settings, Library, gallery, Export, About, update, prompts) | `Dialog`'s `fade` | `none` | tested (open, close) |
| Palette rows, theme and format rows, gallery cards, Select options | wash `instant` on hover and focus | no wash | not checked (no screenshots taken) |
| A radio row is chosen (Settings themes, Export formats, starters) | colour of border and wash at `instant`; no slide, the rows are a grid | instant | tested (Settings theme, Export format) |
| The Library tab changes | the underline slides to the tab (`base`, ease-in-out); the panel swaps at once | instant underline | not tested |
| The preview-dim slider is dragged | none: the thumb follows the pointer; its wash `instant` | no wash | not tested (drag) |
| A Select opens | grows from its trigger (`slow`, ease-out) as the other menus do | instant | not tested |
| A toast comes and goes | the stack's own enter and leave at `base` (`transition-all`, ease-out) | none | tested (appears, Escape dismisses); motion not watched |
| The update notice appears under the header | instant: it is news, not something the user just did | — | not tested |
| The template gallery fills (search, catalog arrives) | instant swap of the list, a status line says "Loading…" | — | not tested (network) |
| Theme changes in Settings | instant swap of every token, as the system's own switch | — | tested |

## Sidebar: motion inventory

The workspace sidebar (`src/workspace/`, `src/pages/`). Written before the code; "tested" means a
headless test drives the change and checks the result, not that the motion was watched.

| Change | Tool, tokens | Reduced motion | Checked |
| --- | --- | --- | --- |
| A row's hover and current wash (`NavRow`) | background wash, `instant` (`WASH`) | instant | screenshots |
| The ⋯ button appears on hover or focus of its row | opacity, `instant` | instant | tested (pressed while shown); motion not watched |
| A folder opens or closes (disclosure chevron) | instant swap of the glyph and the rows beneath: a tree row is not something the user waits for | — | tested |
| A page or folder is added, moved, deleted | instant: the list is data, the live region says what happened | — | tested |
| The drag marker (line before or after a row, outline on a folder) | instant: it follows the pointer, so easing would trail it; the dragged row drops to 50% opacity | — | tested (hold, escape, drop); screenshots |
| Dropping on a row inside a closed folder | the folder opens (instant) | — | tested |
| The space switcher, row menus, the footer menu | grow from the trigger, `slow` (`POPUP_MOTION`), leave at `base` | instant | tested (open, choose) |
| Workspace dialog | `fade` (the `Dialog` control) | `none` | tested |
| Rename in place | instant swap of the label for the field, focused with its text selected | — | tested |
| The status line (the live region) changes text | instant | — | tested |
| The Import… row's menu (Typst, Word, Markdown, Folder) | grows from the row, `slow` (`POPUP_MOTION`), leaves at `base`; the row washes as a `NavRow` (`ActionMenu` `row`) | instant | tested (open, choose); motion not watched |
| Files dragged over the sidebar: a primary wash and a ring (as a folder row taking a drop); gone on leave or drop | background and ring, `instant` (`WASH`) | instant | the drop is tested; the drag-over is not (the test API has no drag-over); not watched |
| An import makes its page | instant, as any added page; revealed, opened and announced in the live region | — | tested |

## Preview and panes: motion inventory

The preview, its strips and the document rail (`src/preview/`, `src/pane/`). "Tested" means a
headless test drives the change and checks the result; no motion was watched in a running window
(headless has no frames), so each motion line says "motion not watched".

| Change | Tool, tokens | Reduced motion | Checked |
| --- | --- | --- | --- |
| Zoom (buttons, `mod+-`, `mod+=`, `mod+0`, Ctrl+wheel, pinch) | instant: the pages are redrawn by Rust at the new width, so an eased scale would show a blurred stretch of the old PNG; the scroll offset keeps the content under the pointer where it was | — | tested (buttons, remembered); keys, wheel and pinch not driven |
| A page's PNG is replaced by a new compile | the old image stays as the placeholder until the new one has loaded (no white flash) | — | tested (page stays through an error); not watched |
| Preview follows the editor's scroll, the caret leaving view, a click's block | `scrollTo` animated (the platform's own scroll animation) | instant | tested against a fake editor; not watched |
| `show-caret` marker | fades in and out, opacity `base` (240ms, ease-in-out), held 1.2 s | instant | tested (it appears and goes); not watched |
| Errors panel appears over the pages, "Showing the last version that compiled" | instant: it is an alert about what the user just typed, and the pages under it must not move | — | tested |
| "Compiling…" and the errors chip in the header | instant, and only after 300 ms, so a quick compile flashes nothing | — | tested |
| "Rendering…" before the first compile | instant | — | tested |
| The preview hidden (edit mode): the page compiles after a pause in the typing, the rendered blocks follow | the crops swap as they do while it shows (old image as placeholder) | — | tested (`preview.test.tsx`); swap not watched |
| Follow toggle, zoom buttons, rail buttons | wash `instant`, press scale (the `ui` buttons) | no scale | screenshots not taken |
| Rail folds to its strip or opens | `LayoutAnimation` via `glideNextLayout()`, `base` | instant | tested (state, storage); motion not watched |
| Rail tab changes (Contents, Files) | the segmented selection slides (`ui` `Segmented`, `SLIDE`) | instant | tested |
| Current heading mark moves while scrolling | row wash `instant` | instant | tested (the mark follows the scroll) |
| Second pane opens, closes (open to the side, Close) | the shell's `LayoutAnimation` (`setSplit`) | instant | tested |
| A file of the page replaces the editor (a Files row, Back to main.typ, main.typ) | instant swap: the rail row's wash marks the choice, and the editor kept underneath returns as it was | — | tested (`pane/fileViews.test.tsx`) |
| A .bib's entry list follows the typing | instant, 200 ms after the typing pauses (a large file isn't parsed per key) | — | tested |
| An image asset's picture loads | instant at its own size, narrower when the pane is; "Loading…" before | — | tested (it shows); not looked at |

## Lanes: where features plug in

`src/shell/AppShell.vue` is the frame. Slots: `title`, `status`, `actions` (header), `notices`
(under it), `sidebar`; and per pane, as props taking `{ pane }` (`PaneContext`: `key` "a" or
"b", `index`, `mode`, `focused`, `split`, all live): `editorStrip`, `editorStripEnd`, `editor`,
`rail`, `previewStrip`, `previewStripEnd`, `preview`; and `blank(pane)`, true for a pane with nothing to show
(drawn as one area, its `editor` slot alone). A pane's slot runs once for the pane's life:
read `pane.mode` and `pane.focused` in bindings, never copy them.

Commands (`src/shell/commands.ts`): ids, labels and shortcuts from main's `commands.ts` and
`menu.rs`. A lane calls `useCommand(id, handler, enabled?, checked?)` in its component (or
`register(...)`, which returns its remover) and `useSubmenu(id, items, select)` for a submenu.
A registered command gets its shortcut and its place in the application menu; an unregistered one
is left out. `run(id)` runs one from a button or the palette; `PALETTE` and `paletteCommands` are
the palette's.

## Source mode: motion inventory

`src/source/`: the Blocks | Typst switch, the page's source editor and the atoms' source fields.

| Change | Tool, tokens | Reduced motion | Checked |
| --- | --- | --- | --- |
| Blocks / Typst chosen (switch, `mod+alt+s`, View menu) | the switch's selection slides (`Segmented`, `SLIDE`, `base`); the editors swap at once, since the source editor takes the keyboard and a fade would hold back typing | instant | tested (switch, shortcut); motion not watched |
| Highlighting arrives, errors are underlined | instant: they follow the text as it is typed, a fade would flicker at every pause | — | tested (decorations, diagnostics as data) |
| A source notice appears (text kept open, edits lost on a switch) | instant, as the file notices | — | tested (notice text) |
| An atom's source field opens or closes (select, Escape, Ctrl+Enter) | instant swap of the chip and the field, the selection border's colour as before | — | not tested headless (node views) |

## Block editor: motion inventory

`src/editor/`: the document's blocks, their rendered crops, the bubbles and menus around them.

| Change | Tool, tokens | Reduced motion | Checked |
| --- | --- | --- | --- |
| A block the preview revealed (a click in the preview) | node decoration: lit at `bg-primary/25`, held 1.2 s, then `REVEAL_FADE` (colour, `slow`, ease-out) | the fade is cut (`motion-reduce:transition-none`); the highlight still holds and goes | tested (decorations as data); fade not watched |
| An atom's source field opens (Enter, a press) or closes (Escape, Ctrl+Enter) | instant swap of the chip and the field | — | tested (`editor.test.tsx`) |
| A rendered call or raw block opens its field | the render stays where it was, the field appears under it at once; the render swaps to the typed source's as it compiles, the old image as placeholder | — | tested (`looks.test.tsx`); swap not watched |
| A rendered `#table(..)` opens as a table | instant replace, caret in its first cell | — | tested (`editor.test.tsx`) |
| Alt+F10 puts the keys on a bubble's buttons; arrows move the mark | the marked button's ring (`MARKED`, `ring-2 ring-ring`) moves at once, as the keyboard's own focus ring does | — | tested (`menus.test.tsx`: the keys act); ring not looked at |
| Editor zoom (strip buttons, Ctrl/⌘ + − 0, Ctrl/⌘ + wheel) | instant: the text is laid out again at the new sizes, an eased scale would stretch it | — | tested (`strip.test.tsx`, `editor.test.tsx`) |
| A bubble by the caret appears (the block menu on `/`, `#` or `@`; the format bubble on a selection; the link bubble) | `<Transition>` with `POPUP_ENTER`: grows in as the other popups do (`slow`, ease-out, from 0.97 and 4pt above); going from one bubble to another (format to link) swaps at once; it leaves at once, since its content (the menu's items, the selection) goes with it | instant (NSH lands the motion) | tested (`menus.test.tsx`: shows, keys act); real window: smoke "slash menu", "formatting bubble"; motion not watched |

## Header title and status: motion inventory

The header's middle (`src/workspace/HeaderTitle.vue`, `src/preview/CompileStatus.vue`): the
page's breadcrumbs, its title and star, an open file's badge and rename, the status line and the
offline badge. Written before the code; "tested" means a headless test drives the change.

| Change | Tool, tokens | Reduced motion | Checked |
| --- | --- | --- | --- |
| Another page shows (crumbs, title, star swap) | instant: the page itself swaps at once, the header follows it | — | tested |
| A crumb or the file's name under the pointer | wash `instant`, press scale (the `ui` `Button`) | no scale | not watched |
| The star is pressed | the glyph swaps outline to filled at once; wash and press scale of the `ui` `IconButton` | no scale | tested |
| The file's name becomes the rename field and back | instant swap, the field focused with its text selected (`InlineInput`) | — | tested |
| A name the field can't take | the problem shows beside the field at once, in the danger colour | — | tested |
| The dirty dot comes and goes | instant: it follows typing | — | tested |
| Status line text ("Compiled in N ms", "Compiling…", the errors chip) | instant; "Compiling…" only after 300 ms | — | tested |
| Offline badge comes and goes | instant: it is news, not something the user did | — | tested |

## Screenshot review (2026-12-10)

The main screens in a real Linux window, light and dark, are taken by
`screenshots.test.tsx` (skipped headless) into `screenshots/{light,dark}/`:
01 the empty workspace, 02 a page with headings, a list, a table and math in
Both, 03 source mode, 04 the command palette, 05 Settings, 06 a nested page
tree, 07 the window at 1080 wide with the sidebar. The window opens at
nsh.json's 1280×800 whatever `open`'s `width` says, headless too, and
`colorScheme` in `open` does switch a real window to dark. Under Wayland KWin
picks the screen and the window can't move itself: on this desk's 1080-wide
portrait screen `setViewport(1280, …)` can't widen it, so the committed
pictures (1.3 MB, added past the root `screenshots/` ignore) are 1080×800 at
scale 1, all seven at that size. An earlier run landed on a wide screen at 1280×800
(scale 2, 4 MB, not kept); findings seen only there say "at 1280". The files
rail is not taken: a page shows its Files tab only once it has a file, Files…
on a page without one opens the system's file chooser, and a picture given by
`paste` or `dropFiles` added no image, no Files tab and no toast in a real
window (New from template… was not tried). The finishing checklist was run
on them (below, "Finishing checklist").

What the real-window smoke run turned up, from its failure pictures at
1080×800 in the desktop's dark appearance:

- The document rail holds the chosen heading for `PIN_HOLD` (900 ms) after a
  press on it, so a scroll right after it does not move the mark. Main unpins
  on the reader's wheel or key at once. Minor; the smoke step waits it out.
- A fresh empty math or Typst block (the `/math` item, `$$ `) did not open its
  field; it waited for a press or Enter. Fixed: as main's `source-view.ts`
  ("starts in edit mode"), `SourceAtom.vue` opens an empty atom's field as it
  is made while the editor has the keyboard; `editor.test.tsx` follows main's
  flow (no Enter after `$$ `).
- Inline math's field closed after its first key: each key wrote the node, the
  line was laid out again and the field lost the keyboard. Fixed in
  `SourceAtom.vue` (an inline field writes as it closes), tested headless.
- Escape in an inline math field put the old source back but left the field
  open: an `Input`'s `onKeyPress` never reports Escape (typed text, Backspace
  and Enter only). Fixed: the inline field binds Escape (`keymap`,
  `overFocused`) while it has the keyboard, as `SourceField` does.
- At 1080 points with the sidebar shown, the editor side is under 520, so the
  editor's zoom controls and the rail hid. Main folds the rail there too
  (`PageView.vue`, `NARROW_SIDE_PX`) but always shows the zoom. Fixed: the
  zoom now hides by width only while two panes show (their strip also holds
  the pane's title and Close); the rail folds to its tab strip, as main's (07).
- A press on the editor shortly after switching to Editor mode was lost twice in
  a row; two seconds later it worked. Cause not looked into.
- The sidebar footer showed "New page" beside "Mycel ▾" after a page was made:
  the store's last message, drawn as a live region. Main has no such line: it
  says a workspace action's outcome as a toast (`notify`) and says nothing of
  a new page. Fixed: the store says moves, deletes, imports and failures as
  toasts and only announces a new page or folder; the footer holds the menu
  and the cog, as main's.
- Those toasts then covered the header: the toast overlay spanned the window's
  width and took presses beside its card. Fixed in `ToastStack.vue` (the
  overlay lets presses through, its card takes them), tested in
  `dialogs.test.tsx`.
- The paper stays white in dark, as it should.
- Real-window driving (nsh test 0.8.1 on Linux): `keyboard.press` reaches a
  shortcut, a menu item or a focused input, never a focusable view's
  `onKeyDown`, so the preview's Ctrl+0 can't be driven; `keyboard.press` types
  only unshifted keys; `type` hands the text over in one go, so the block menu
  opens only on its trigger typed alone; KWin may put the window on a 1080-wide
  screen, so the smoke window is 1080 wide.

Second smoke lane (Q2, 2026-12-10), the steps ported since:

- The pane bar kept the title a page had when it was opened, so a new page
  stayed "Untitled" there after its first heading named it. Fixed: it shows the
  title now (`paneTitles()` in `Workspace.vue`, as the narrow switch did).
- The files rail read a page's files only when the page opened: a pasted image
  or a source added from the `@` menu didn't show until the page was opened
  again. Fixed: the editor emits `filesChanged` when it writes a file of its
  page, and the workspace reads them again.
- Ctrl+\ on a page made with New page and filled in (its Typst pasted in the
  Typst view) opened the second pane with an empty block editor, while its
  preview showed the page. Fixed: the mirror's start (`sideBlocks` in
  `Workspace.vue`) was a `computed`, which apparently kept an older read of the first
  editor's blocks (they are not reactive); it is read as the editor is made.
- Typing in the mirrored second pane did nothing (no letter on either side), so
  the "both panes edit one document" smoke step failed. Fixed: the second
  pane's editor is made read-only (`sideEditable` needs both editors' bridges,
  `mirrors`, and its own registers only once it is mounted), and `Editor.vue`'s
  watch of `editable` took its first reading after that registration, so it
  saw `true` already and never called `setEditable`. The watch is immediate
  now. Tested headless (`pane/windowWiring.test.tsx`: typing in either pane
  shows in both; `pane/sync.test.ts`: each edit is written once) and in the
  real-window smoke step, which passes.
- The inline field's Escape binding is released whenever the field closes
  (Enter and Backspace close it without a blur of their own).
- Not fixed: the rail's `PIN_HOLD` (not looked into beyond `rail.ts`). Main
  unpins on the reader's wheel or key; `rail.ts` hears only the editor's
  scrolls (`bridge.onScroll`), which don't say who scrolled. Telling the
  reader's wheel apart would need the editor to report it.
- In a real window `open`'s `width: 760` was not kept (the window opened as
  wide as the others); `app.setViewport` resizes it.

### Finishing checklist (screenshots 01–07, light and dark)

- **Radius:** passed. Controls 6pt, popups and dialogs 8pt, rows 4pt; pills only on the segmented controls.
- **Typography:** passed, with the findings below. The editor's text is the template's (Mycel's default), not UI type.
- **Spacing and alignment:** fixed the dialog title's focus ring, which touched the title's first letter (05):
  it now sits 6pt outside the text, the text still on the dialog's edge (`ui/Dialog.vue`).
- **Colour and surfaces:** fixed the sidebar's two headings, "Pages" above the space switcher and "PAGES"
  above the tree (01, 06): main names the sidebar only for screen readers, so the shell's `Sidebar` does
  too. Dark is balanced except the rendered blocks (below).
- **Hover, pressed, other states, motion and sound:** not checked: still pictures do not show them (the
  motion inventories above say what was tested). The one state the pictures show, the selected row and the
  focused dialog title (05, 06), is distinct from the rest.
- **The `ui` layer, component standards:** not audited in this pass; only what the pictures show was
  judged (control heights match across the header, the strips and the dialog buttons).
- **Accessibility and keyboard:** not checked from pictures; the headless suite drives the keyboard paths,
  and no screen reader was tried (PARITY, "Announcer").
- **Platforms:** the pictures hold the content area only, so the window's own title bar isn't judged here.
- **States of content:** the empty tree says "No pages yet." (01); 07 is the same picture as 06 in both
  schemes (the window was already 1080 wide); checked at 1080 wide (all of the
  committed set) and at 1280 (the earlier run), not at a larger text size.

Not fixed, one line each (the screenshot it shows in):

- Dark: a rendered math or Typst block sits on a white box in the editor (02, 06, 07 dark). Main draws the
  renders as ink on transparent and inverts them in dark (`style.css` `--render-filter`, not for
  `data-opaque` crops); here the crops come from the paper's opaque PNG, so a filter alone would invert
  coloured figures too.
- The header's title reads "Untitled" on the welcome document, whose heading is "Welcome to Mycel" (01).
- The status line "Compiled in N ms" sits beside the title with no page open and at the far end beside the
  view switch with one (01 against 02): it moves.
- Settings' scroll ends mid-way through the last row of themes: at 1280 it cut off "Mocha" under its
  swatch, at 1080 the swatch itself, with nothing showing the pickers and the dim slider below (05).
- Settings' title, focused as the dialog opens, wears a full-width ring that reads like a text field (05).
- The command palette's last visible row is cut by the panel's bottom edge (04, at 1280); the list scrolls.
- Fixed regression from this review: a failed read of the pages or the workspaces was only logged, and the
  tree said "No pages yet." (01). The tree now says the failure in that empty state's place, as main's tree
  says "Couldn't read the folder" (`FolderProjects.vue`): "Couldn't read the pages: …" or "Couldn't read the
  workspaces: …" in the destructive colour, role alert (`PageTree.vue`, the store's `readError`; a good read
  clears it). Not a toast: that failed `shortcuts.test.tsx`, whose headless window has no data folder, so its
  reads always fail. Tested in `workspace/store.test.ts` and in the whole window (`workspace/workspace.test.tsx`).
- The editor's blocks have no space between a list, a table and the next paragraph (02); the preview
  spaces them. This is the template's look in the editor; not compared with main.
- Inline math shows its source as a code chip in the editor (02): main does the same (`source-view.ts`
  gives inline nodes no render), so it is not a defect of the port.
