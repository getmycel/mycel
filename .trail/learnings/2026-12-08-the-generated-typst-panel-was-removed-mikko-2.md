---
title: The generated Typst panel was removed; the smoke test reads a hidden dev-only copy
author: Mikko
date: 2026-12-08
branch: main
cost: { minutes: 4, tokens: 19506 }
id: l-f9e9a792
scope: repo
status: active
replaces: l-43dfc4dc
src: agent
touches:
  - apps/web/e2e/csp.ts
  - apps/web/e2e/offline.ts
  - apps/web/e2e/readme-shots.ts
  - apps/web/src/components/editor/EditorPane.vue
---

## Decided
- The "Generated Typst" disclosure under the editor was removed once the pane's Typst switch showed the source. The smoke test checks the serializer output in about 35 places, so dev builds keep a hidden `.source pre` copy. Production builds leave it out.
- In the code: apps/web/src/components/editor/EditorPane.vue (`v-if="dev"` hidden div). The production-build e2e scripts (csp.ts, offline.ts, readme-shots.ts) wait on the editor text "A live plugin" to know the IEEE sample is open.

## Watch out
- Run `bun run build:wasm` after pulling Rust doc-model changes before running the smoke test. A stale local engine made the tables step time out (the table showed in the editor but never reached the generated Typst), which looked like a regression and wasn't.
