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
  - apps/nsh-spike/src/editor/editorContext.ts
  - apps/nsh-spike/src/editor/looks.ts
---

## Decided
Per-editor state that node views need goes through an id in the atom extensions' options: `mycelExtensions({ editorId })` and `contextOf(props)` in the editor context module, because nsh-vue's provide/inject doesn't reach node views and `props.editor` isn't the session object.
The editor's rendered-block crops are cut from the preview session's page PNGs, and only from a page image the engine's editorRegions returns when it returns one, because editorRegions gives rects but an empty `pages` list for an ordinary compile (its pages are "instead of the preview's", for cropped-block boxes or one-column layouts).

## Tried and ruled out
A WeakMap keyed by the RichEditorSession, read with `props.editor` in the node view: never matched (the reference chips stopped showing), because RichNodeViewProps.editor returns a fresh wrapper.
Cropping only from editorRegions' pages: every crop came back empty in the app test.

## Watch out
In the code: apps/nsh-spike/src/editor/editorContext.ts, schema.ts mycelExtensions. Close the context on unmount (Editor.vue does).
nsh-vue's v-for key function gets only the item, never the index: `:key="i"` compiles to `__props.i` and fails the type check. Key by the item's own fields.
In the code: apps/nsh-spike/src/editor/looks.ts computeLooks, followLooks.ts.
