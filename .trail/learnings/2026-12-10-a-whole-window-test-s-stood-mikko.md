---
title: "A whole-window test's stood-in module hands bytes to the app as a plain object, so file reads are converted back"
author: Mikko
date: 2026-12-10
branch: port/nsh-editor
id: l-0a58e627
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/src/native/workspace.ts
  - apps/desktop-nsh/src/pane/fixture/fakeWorkspace.ts
  - apps/desktop-nsh/src/pane/fileViews.test.tsx
---

## Decided
The page-file facade turns what `Pages.readFile` resolves back into a Uint8Array when it isn't one, so whole-window tests can read the fake page store's files (text views, chapters, assets, .bib counts).

## Tried and ruled out
Decoding what the stand-in returns directly: `TextDecoder.decode` throws "not an ArrayBuffer or ArrayBufferView" and every file view showed "This file is no longer on the page.". A stand-in can't return a real Uint8Array: values cross from the test to the app serialized, and a typed array arrives as `{0: …, 1: …}`.

## Watch out
Writes go the other way with the same shape: the fake's `Pages.writeFile` receives a plain object, so a test reads it with `Uint8Array.from(Object.values(…))` and sizes it with `Object.keys(…).length`. Uppercased text (`uppercase` class) shows in `app.texts()` in capitals, so assert "1 ENTRY", not "1 entry".

In the code: `apps/desktop-nsh/src/native/workspace.ts: asBytes`, `apps/desktop-nsh/src/pane/fixture/fakeWorkspace.ts`, `apps/desktop-nsh/src/pane/fileViews.test.tsx`.
