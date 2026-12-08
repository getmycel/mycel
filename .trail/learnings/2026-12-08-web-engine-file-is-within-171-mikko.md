---
title: "Web engine file is within 171 KB of Cloudflare's per-file size limit"
author: Mikko
date: 2026-12-08
branch: t3/block-editing-missing-features
cost: { minutes: 15, tokens: 82024 }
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
---

## Watch out
- Cloudflare rejects any single static file over 25 MiB (26,214,400 bytes), and the engine WASM is almost that large. Growth past the limit would fail the deploy job.
- Measured 2026-12-08 on the table-blocks branch: 26,043,027 bytes, 171 KB under the limit (the earlier note said ~25,950,554; no main build was measured alongside, so the growth isn't attributed).
- In the code: `packages/engine/pkg/mycel_engine_wasm_bg.wasm`, built by `bun run build:wasm`. Check its size after engine, doc-model or dependency changes before pushing to main.
