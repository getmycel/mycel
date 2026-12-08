---
title: "The document rail starts folded beside a narrow editor side, so tests must open it from its strip"
author: Mikko
date: 2026-12-08
branch: fix/opencloud-ci
cost: { minutes: 4, tokens: 109271 }
id: l-ec0da54d
scope: repo
status: active
src: agent
touches:
  - integrations/opencloud/e2e/bundled.ts
  - apps/web/src/components/pane/PageView.vue
---

## Decided
Beside an editor side under 520 px (two panes, the OpenCloud test's 1200 px frame with the preview) the rail is shown folded on purpose. The fold is intended behaviour, so tests open it themselves; it was not changed back to start open.

## Watch out
Folded, the rail has no tab buttons (`.rail-tab-files`), only the strip's `.rail-open-files` / `.rail-open-contents`. A test that looks only for the tab finds nothing, skips the click and reads an empty files list. The OpenCloud e2e failed on main this way after the document rail landed.

In the code: apps/web/src/components/pane/PageView.vue (NARROW_SIDE_PX), DocumentRail.vue (folded strip), integrations/opencloud/e2e/bundled.ts.
