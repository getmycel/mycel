---
title: "The sidebar's first width stays 240, not main's 256, because the preview rail folds beside an editor side under 520pt"
author: Mikko
date: 2026-12-10
branch: port/nsh-workspace
id: l-6f8bd9ab
scope: repo
status: active
src: agent
touches:
  - apps/nsh-spike/DESIGN.md
  - apps/nsh-spike/PARITY.md
  - apps/nsh-spike/src/native/NATIVE_TODO.md
  - apps/nsh-spike/src/native/files.ts
  - apps/nsh-spike/src/shell/layout.ts
  - apps/nsh-spike/src/ui/ActionMenu.vue
  - apps/nsh-spike/src/workspace/WorkspaceSidebar.vue
  - apps/nsh-spike/src/workspace/backend.ts
  - apps/nsh-spike/src/workspace/fixture/SidebarFixture.vue
  - apps/nsh-spike/src/workspace/memory.ts
---

## Decided
The nsh port keeps the sidebar's default width at 240 points while main uses 256. With 256, a 1280pt window showing editor and preview side by side leaves the editor side at 512pt, under the rail's narrow threshold (520), so the rail starts folded and sixteen preview, pane and template window tests that expect the open rail time out.

## Watch out
Changing the sidebar default, the window width the test fixtures use, or the rail's narrow threshold moves this edge. Run the whole nsh-vue test suite after any of them, not only the shell tests: the failures show up in preview/, pane/ and library/ tests as "contents-entry never showed" or "rail-tab never showed".

In the code: apps/nsh-spike/src/shell/layout.ts SIDEBAR_DEFAULT; apps/nsh-spike/src/pane/rail.ts NARROW_SIDE; apps/nsh-spike/src/pane/PaneRail.vue `narrow`.
