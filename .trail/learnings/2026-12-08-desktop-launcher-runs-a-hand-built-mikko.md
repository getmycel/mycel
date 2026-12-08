---
title: Desktop launcher runs a hand-built binary that silently goes stale
author: Mikko
date: 2026-12-08
standing: true
id: l-86297281
scope: repo
status: active
src: init-sessions
---

## Watch out
- A missing right-click menu turned out to be a two-day-old build; no code was wrong. The launcher points at a bare build output that never updates itself.
- In the code: The launcher runs `target/release/mycel-app`. After desktop changes, rebuild it. The built-in updater only works for installed bundles (AppImage etc.), not this binary. Check the binary's date before debugging 'missing feature' reports.

_From past Claude sessions here, Dec 7._
