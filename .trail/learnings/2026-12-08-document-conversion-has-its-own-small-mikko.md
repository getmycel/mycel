---
title: "Document conversion has its own small WASM build, apart from the engine"
author: Mikko
date: 2026-12-08
standing: true
id: l-fd18df12
scope: repo
status: active
src: init-review
---

## Decided
- The converter needs no Typst compiler, so it ships as a separate roughly 0.9 MB module. That keeps the main engine WASM under the Workers 25 MiB size limit.
- In the code: Keep `crates/convert` (`mycel-convert`) free of Typst compiler dependencies. Its output goes to `packages/engine/pkg-convert/` and is exposed as `convertDocument()` in `@mycel/engine`.

_From PR #1 here, Dec 6._
