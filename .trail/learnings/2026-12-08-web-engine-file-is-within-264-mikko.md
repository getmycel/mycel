---
title: "Web engine file is within 264 KB of Cloudflare's per-file size limit"
author: Mikko
date: 2026-12-08
standing: true
id: l-6c4e3c6a
scope: repo
status: active
src: init-sessions
---

## Watch out
- Cloudflare rejects any single static file over 25 MiB, and the engine WASM is now almost that large. Growth past the limit would fail the deploy job.
- In the code: Engine WASM is ~25,950,554 bytes; the limit is 26,214,400. Check the size after engine or dependency changes before pushing to main (`packages/engine` build:wasm output).

_From past Claude sessions here, Dec 7._
