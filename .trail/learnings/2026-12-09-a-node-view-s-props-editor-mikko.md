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
---

## Decided
Per-editor state that node views need goes through an id in the atom extensions' options: `mycelExtensions({ editorId })` and `contextOf(props)` in the editor context module, because nsh-vue's provide/inject doesn't reach node views and `props.editor` isn't the session object.

## Tried and ruled out
A WeakMap keyed by the RichEditorSession, read with `props.editor` in the node view: never matched (the reference chips stopped showing), because RichNodeViewProps.editor returns a fresh wrapper.

## Watch out
In the code: apps/nsh-spike/src/editor/editorContext.ts, schema.ts mycelExtensions. Close the context on unmount (Editor.vue does).
