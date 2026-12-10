---
title: "In nsh-vue components, don't give array or object props a factory default"
author: Mikko
date: 2026-12-09
branch: port/nsh
id: l-31fe510b
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/src/ui/CodeEditor.vue
---

## Decided
Leave array and object props without a default in `withDefaults` and read them as `props.x ?? []` where they are used, because nsh-vue's `__defaults` passes a factory default such as `() => []` through as the function itself, not its result.

## Watch out
A component that spreads or iterates such a prop fails with "value is not iterable", but only when a parent leaves the prop out, so its own tests can pass. Two lanes of the NSH port hit it: the document rail, and the code editor, where a source field in the block editor broke the typing-rules test.

In the code: apps/desktop-nsh/src/ui/CodeEditor.vue (decorations, diagnostics), the PaneRail component in lane C's preview code.
