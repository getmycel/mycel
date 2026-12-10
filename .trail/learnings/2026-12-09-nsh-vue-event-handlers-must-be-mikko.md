---
title: "nsh-vue event handlers must be a plain name or member, not a call followed by a member"
author: Mikko
date: 2026-12-09
branch: port/nsh-source
id: l-7212f5a6
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/Workspace.vue
---

## Watch out
In an nsh-vue template, `@session="sourceModeOf('a').attach"` compiled without error but never called `attach`: the event fired and nothing happened (source mode stayed unavailable, the switch dimmed). Hoisting to `const sourceA = sourceModeOf("a")` in the script and writing `@session="sourceA.attach"` works. Vue itself treats the first form as a method handler; nsh-vue apparently does not.

In the code: apps/desktop-nsh/Workspace.vue (`sourceA`, `sourceB`), caught by src/source/source.test.tsx.
