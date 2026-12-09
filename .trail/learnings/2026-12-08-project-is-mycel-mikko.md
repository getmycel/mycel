---
title: "Project is \"Mycel\""
author: Mikko
date: 2026-12-08
id: l-0bb0b2c3
scope: repo
status: active
touches:
  - docs/PROGRESS.md
  - docs/PLAN.md
  - "crates/typst-world/src/lib.rs#file"
  - "crates/typst-world/src/sdk.rs#file"
  - "crates/typst-world/src/lib.rs#request"
  - "packages/store/src/assets.ts#request"
---

## Decided
The project in this directory is named **Mycel** (chosen 2026-11-29). It is a Typst-native, self-hosted Notion alternative: a hybrid block editor that serializes to `.typ`, with live and preview-only modes. Plugins are Typst packages plus a virtual `@mycel/sdk` package (`request()`, `opencloud.file()`, `query()`), and plugin manifests live under `[tool.mycel]` in `typst.toml`. OpenCloud is an integration for import, export and `/opencloud` embeds, not the storage layer.

The stack was settled with the user: Rust/axum server, Postgres, optional Valkey/Redis cache, Yjs+yrs, Vue 3 + Tiptap, Tauri 2 everywhere, OIDC auth, and **Bun** as the JS package manager and runtime (not pnpm or npm). The first target is self-hosted, with data scoped by `workspace_id`. The user rejected GPUI because it would mean a second UI.

Naming: crates `mycel-*`, npm `@mycel/*`, GitHub org `getmycel` (free as of 2026-11-29), domain `getmycel.dev` (free then).

Full plan: `docs/PLAN.md`.

**Why:** these were long design discussions.

## Watch out
Use these names and decisions when scaffolding. Don't re-ask about settled stack choices.

Resume point: `docs/PROGRESS.md` in the repo is the handoff log (status, next steps, gotchas). Read it first, and update it at the end of a session. `docs/PLAN.md` is a copy of the approved plan. The user asked for this so work can continue on another day if tokens run out.

_From Claude Code's memory of this repo, last updated Nov 29._
