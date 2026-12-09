---
title: "Cloudflare's own Git builds can't build the web app; deploy from GitHub Actions"
author: Mikko
date: 2026-12-08
standing: true
id: l-9c1aebd9
scope: repo
status: active
src: init-sessions
touches:
  - ".github/workflows/ci.yml"
---

## Decided
- Cloudflare's Git-connected build failed because the web app needs Rust to build its WASM engine, and their image has only Bun and Node. Until then deploys were manual, so nobody noticed.
- In the code: Deploy is the `deploy-app` job in `.github/workflows/ci.yml` (wrangler deploy for `apps/web-host`), after the rust and web jobs pass on main. Needs secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Keep the Worker's Git connection in Cloudflare off.

_From past Claude sessions here, Dec 7._
