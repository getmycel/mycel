---
title: The generated Typst panel was removed; the smoke test reads a hidden dev-only copy
author: Mikko
date: 2026-12-08
branch: main
cost: { minutes: 4, tokens: 99998 }
id: l-43dfc4dc
scope: repo
status: active
src: agent
touches:
  - apps/web/src/components/editor/EditorPane.vue
---

## Decided
- The "Generated Typst" disclosure under the editor was removed once the pane's Typst switch showed the source. The smoke test checks the serializer output in about 35 places, so dev builds keep a hidden `.source pre` copy. Production builds leave it out.
- In the code: apps/web/src/components/editor/EditorPane.vue (`v-if="dev"` hidden div). The production-build e2e scripts (csp.ts, offline.ts, readme-shots.ts) wait on the editor text "A live plugin" to know the IEEE sample is open.

## Watch out
- On main (2026-12-08) the smoke test also times out at the tables step (the wait for `table.header(` right after "function block editing works"), before the known pane-sync failure.
