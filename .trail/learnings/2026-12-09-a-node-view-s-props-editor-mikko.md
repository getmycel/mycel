---
title: "A node view's props.editor is a new wrapper on every read, so it can't key a map"
author: Mikko
date: 2026-12-09
branch: port/nsh-editor
id: l-92f38609
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/src/editor/editorContext.ts
  - apps/desktop-nsh/src/editor/looks.ts
  - apps/desktop-nsh/.gitignore
  - apps/desktop-nsh/PARITY.md
  - apps/desktop-nsh/src/editor/Editor.vue
  - apps/desktop-nsh/src/editor/documentFonts.ts
  - apps/desktop-nsh/src/editor/fixture/LooksApp.tsx
  - apps/desktop-nsh/src/editor/fixture/LooksFixture.vue
  - apps/desktop-nsh/src/editor/followLooks.ts
  - apps/desktop-nsh/src/editor/headingLook.test.ts
---

## Decided
Per-editor state that node views need goes through an id in the atom extensions' options: `mycelExtensions({ editorId })` and `contextOf(props)` in the editor context module, because nsh-vue's provide/inject doesn't reach node views and `props.editor` isn't the session object.
The editor's rendered-block crops are cut from the preview session's page PNGs, and only from a page image the engine's editorRegions returns when it returns one, because editorRegions gives rects but an empty `pages` list for an ordinary compile (its pages are "instead of the preview's", for cropped-block boxes or one-column layouts).
Heading looks (font, size, colour) go in the RichEditor's `styles.nodes["heading[level=N]"]`, one look per level from the first heading of that level, not in node decorations. The heading number is a Text in the content layer over a spacer widget (`spec.class: "w-[Npx] h-px"`), because a widget decoration is an empty view.
Decorations are set only when they change (`followLooks.ts`, `headingNumbers.ts` compare a JSON key, starting from "[]").
Alt+F10 works as app bindings over the focused editor (`editor/toolbarKeys.ts`): keymap.bind("alt+f10", …, { when: "always", overFocused: true }) bound on the editor's "focus" and removed on "blur", then a mode binding left/right/home/end/enter/space/escape/tab the same way, the marked button drawn with a ring (`ui` `marked`); the keyboard focus stays in the editor. Under nsh test app.keyboard.press("alt+f10") reaches such a binding.

## Tried and ruled out
A WeakMap keyed by the RichEditorSession, read with `props.editor` in the node view: never matched (the reference chips stopped showing), because RichNodeViewProps.editor returns a fresh wrapper.
Cropping only from editorRegions' pages: every crop came back empty in the app test.
Node decorations with Tailwind classes (`font-[family-name:..] text-[#..] underline`): the block got them, the text inside did not (spanStyle read the editor's own heading style).
A RichEditorPlugin capturing "Alt-F10" (or "F10") never fired: under nsh test, app.keyboard.press("alt+f10") goes to the app's shortcuts and the menu first, never to the editor's keys. Moving the keyboard to the bubble with ref.focus() on its Button and letting nsh/base Toolbar do the arrows: NSH docs say buttons are focus stops, and Toolbar arrows work, only on macOS and the web, not Linux, so it can't be the route on the main desktop.

## Watch out
nsh-vue's watch on several sources (an array of getters) runs when anything it read changed, even when each source's value is the same: compare a key yourself when "unchanged" matters (the toolbar mode left on every mark toggle until `Editor.vue` compared a string of bubble, link editing and selection).
In the code: apps/desktop-nsh/src/editor/editorContext.ts, schema.ts mycelExtensions. Close the context on unmount (Editor.vue does).
nsh-vue's v-for key function gets only the item, never the index: `:key="i"` compiles to `__props.i` and fails the type check. Key by the item's own fields.
In the code: apps/desktop-nsh/src/editor/looks.ts computeLooks, followLooks.ts.
Setting decorations, even an empty set again, after the editor has scrolled broke the preview's Follow (panes.test.tsx "Follow lines the preview up"), so never set them on every compile unconditionally.
In the code: apps/desktop-nsh/src/editor/headingLook.ts, headingNumbers.ts, followLooks.ts.
In this environment a perl s/// pattern containing \| matched as alternation and inserted text at the top of the file; check heads after such edits, or use the Edit tool.
