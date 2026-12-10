---
title: "nsh-vue evaluates a root component's props in the parent's binding"
author: Mikko
date: 2026-12-09
branch: port/nsh-editor
id: l-fa9076c1
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/src/pane/PaneRail.vue
---

## Decided
Wrap a template whose root is another component in a `View` (`PaneRail.vue`), because nsh-vue reads such a root's props where the parent draws it; inside a View's children they are the View's own bindings.

## Watch out
When the parent is a slot (`<slot name="rail"/>` in `Pane.vue`), a change of such a prop draws the slot again and makes a new instance, whose setup changes the prop again. The rail remounted about 5000 times and failed with "a call into JS exceeded its budget of 2000 ms" once the editors registered their bridge with their pane.

In the code: apps/desktop-nsh/src/pane/PaneRail.vue, Workspace.vue (`:pane` on each Editor).
