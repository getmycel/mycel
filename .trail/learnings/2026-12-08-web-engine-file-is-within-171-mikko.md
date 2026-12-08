---
title: "Web engine file is within 171 KB of Cloudflare's per-file size limit"
author: Mikko
date: 2026-12-08
branch: t3/block-editing-missing-features
cost: { minutes: 17, tokens: 106802 }
id: l-0cf30e4e
scope: repo
status: active
replaces: l-6c4e3c6a
src: agent
touches:
  - crates/doc-model/src/serialize.rs
  - packages/editor/src/table.ts
  - packages/editor/src/empty-line.ts
  - apps/web/e2e/smoke.ts
  - packages/editor/src/schema.ts
  - docs/PROGRESS.md
  - docs/DEVLOG.md
  - docs/architecture/mycel-architecture.html
  - apps/web/src/components/editor/EditorContextMenu.vue
  - apps/web/src/style.css
---

## Watch out
- Cloudflare rejects any single static file over 25 MiB (26,214,400 bytes), and the engine WASM is almost that large. Growth past the limit would fail the deploy job.
- Measured 2026-12-08 on the table-blocks branch: 26,043,027 bytes, 171 KB under the limit (the earlier note said ~25,950,554; no main build was measured alongside, so the growth isn't attributed).
- In the code: `packages/engine/pkg/mycel_engine_wasm_bg.wasm`, built by `bun run build:wasm`. Check its size after engine, doc-model or dependency changes before pushing to main.
- Input rules that insert a node (`---` divider, `$$ ` display math) don't check whether the node fits; typed in a table cell they split the table in two. They are wrapped so they do nothing in cells. Text-block and wrapping rules (headings, lists, code fences) check by themselves.
- In the smoke test, the editor's context menu items are plain buttons until focused (role=menuitem is set later): match `.action-menu:popover-open button`.

In the code: crates/doc-model/src/import/table.rs (`table`, `rows`), packages/editor/src/table.ts (`outsideTableCells`, `openTableAsBlocks`, `tableConversion`), apps/web/e2e/smoke.ts ("tables work").

## Decided
- A `#table(..)` becomes a table block only if serializing the block reproduces the table exactly; anything the block can't hold (comments, table.hline(), cell positions, trailing cells, non-paragraph cells, gaps in the grid) stays a function block edited as source. The same rule should apply to the next ones (figure, grid).
- Rows are found by simulating Typst's auto-placement with rowspans; ProseMirror tables omit cells under a rowspan the same way Typst skips them, so rowspan is supported instead of refused.
- Old pages keep their stored blocks: a rendered table converts to a table block on click (via the engine's parse), never on load.
