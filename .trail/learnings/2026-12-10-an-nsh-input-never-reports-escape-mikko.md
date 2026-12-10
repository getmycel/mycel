---
title: "An nsh Input never reports Escape; open's width isn't kept in a real Linux window"
author: Mikko
date: 2026-12-10
branch: port/nsh-preview
id: l-07ddbe58
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/src/editor/SourceAtom.vue
  - apps/desktop-nsh/smoke.test.tsx
---

## Watch out
- An nsh/base `Input`'s `onKeyPress` reports typed text, Backspace and Enter only, never Escape. An inline field that cancels on Escape must bind it through `keymap.bind({ escape }, { overFocused: true, when: "always" })` while it has the focus and unbind on blur (SourceAtom.vue's inline math field; SourceField.vue does the same for block fields).
- In `nsh test --target linux` (KWin), `open`'s `width: 760` was not kept: the window opened as wide as the others and no narrow layout showed. `app.setViewport(760, 800)` after launch resizes it (smoke.test.tsx, narrow screens step).
- A smoke press on a rendered block right after Ctrl+Enter, while its chip gives way to its crop, was lost in one of two runs: wait for `id:block-render` first.
