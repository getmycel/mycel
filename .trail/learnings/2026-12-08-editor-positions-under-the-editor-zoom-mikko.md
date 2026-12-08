---
title: "Editor positions under the editor zoom are found by offsets, not by client coordinates"
author: Mikko
date: 2026-12-08
branch: feat/ux-review
cost: { minutes: 25, tokens: 426991 }
id: l-800a0113
scope: repo
status: active
src: agent
touches:
  - apps/web/src/style.css
  - apps/web/src/utils/fileGroups.ts
  - apps/web/src/components/pane/FilesList.vue
  - apps/web/src/components/pane/ContentsList.vue
  - apps/web/src/composables/useRailTab.ts
  - apps/web/src/components/pane/DocumentRail.vue
  - apps/web/src/components/editor/EditorPane.vue
  - apps/web/src/components/preview/PreviewPane.vue
  - apps/web/src/components/ui/ZoomBar.vue
  - apps/web/src/components/pane/SourceSwitch.vue
---

## Decided
- To find which editor block is at a given height, walk the editor's top-level blocks and measure them with offsetTop up to the document column, multiplied by the column's computed zoom.

## Tried and ruled out
- posAtCoords and getBoundingClientRect on nodes inside the document column: the column has a CSS zoom (the editor zoom), and inside it they don't match where text is drawn. At 250% the probe answered the first block almost everywhere.

## Watch out
- Any new code that maps screen coordinates to editor positions inside the zoomed column hits the same problem. In the code: usePreviewJump.ts followTop (the scroll-follow probe), EditorPane.vue sets zoom on .document.
