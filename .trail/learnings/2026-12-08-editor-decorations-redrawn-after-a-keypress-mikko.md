---
title: "Editor decorations redrawn after a keypress can wipe the user's selection"
author: Mikko
date: 2026-12-08
standing: true
id: l-56790f8a
scope: repo
status: active
src: init-sessions
touches:
  - "packages/editor/test/doc-attrs.test.ts#syncedView.dispatch"
---

## Watch out
- ProseMirror reads the DOM selection after the key that moved it. Compile-result decorations dispatched in between wrote the older selection back, so Shift+Home selections were lost and the smoke test flaked.
- In the code: In `packages/editor/src`, dispatch decoration-only transactions through `dispatchMeta` (`view-meta.ts`), which reads the pending selection first. Don't use a plain `view.dispatch` for heading looks, renders, diagnostics, references or page links.

_From past Claude sessions here, Dec 7._
