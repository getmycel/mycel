---
title: "The libraries live in a separate repository, mounted in the app as the core submodule"
author: Mikko
date: 2026-12-09
branch: chore/split-core
cost: { minutes: 16, tokens: 218732 }
id: l-d1e4f456
scope: repo
status: active
src: agent
touches:
  - docs/DEVLOG.md
  - README.md
  - apps/desktop-mobile/src-tauri/src/lib.rs
  - apps/desktop-mobile/src-tauri/src/webkit.rs
  - Cargo.toml
  - package.json
  - scripts/copy-fonts.ts
  - ".github/workflows/ci.yml"
  - ".github/workflows/desktop-release.yml"
  - AGENTS.md
---

## Decided
The MIT/Apache libraries (crates, packages/editor|engine|store, sdk, plugins, examples) moved to getmycel/mycel-core with their history, and the app includes them as a git submodule at core/, with the same paths under core/. A submodule was chosen over crates.io/npm or git dependencies because the packages export raw TypeScript, the engine's WASM is a build output, and engine changes touch both repositories almost every session; publishing would add a release step to each.

## Tried and ruled out
Making core's crates members of the app's Cargo workspace: a crate belongs to the nearest workspace above it, so cargo refuses. The app excludes core/ and uses path dependencies instead.

## Watch out
A change to core is two commits: push it to mycel-core first, then commit the new core pointer in the app. App CI can only check out a pushed core commit. After a pull or in a new worktree, run git submodule update --init, or core/ is empty or stale.
The WASM engine now builds in core/target, not target/.

In the code: .gitmodules (https URL so CI needs no key), root Cargo.toml (exclude = ["core"]), root package.json (workspaces core/packages/*, scripts call core's), CI checkouts with submodules: true.
