---
title: A root v-if in an nsh-vue component re-runs the slot that made it
author: Mikko
date: 2026-12-09
branch: port/nsh-preview
id: l-22e66ab8
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/PARITY.md
  - apps/desktop-nsh/Workspace.vue
  - apps/desktop-nsh/src/shell/AppShell.vue
  - apps/desktop-nsh/src/shell/shell.test.tsx
  - apps/desktop-nsh/src/pane/DocumentRail.vue
  - apps/desktop-nsh/App.test.tsx
---

## Watch out
A component whose template root is a `v-if` has that condition evaluated by the enclosing slot's insert effect, not by the component. If the condition reads a signal the component also changes (the rail's tabs), the enclosing slot re-runs, makes the component again, and loops until the host stops it with "a call into JS exceeded its budget of 2000 ms". Wrap the template in a root `View` so the condition is inside the component.

## Decided
The headless default window is too narrow for a pane with a rail: tests that open the whole app pass a desktop size (1280x820), or the editor is squeezed to a few points.

In the code: apps/desktop-nsh/src/pane/DocumentRail.vue, apps/desktop-nsh/App.test.tsx.
