---
title: "Link preview card plugin blocked: browsers can't fetch page metadata without CORS"
author: Mikko
date: 2026-12-08
standing: true
id: l-6499fd34
scope: repo
status: active
src: init-sessions
touches:
  - "packages/store/src/index.ts#Workspace.plugins"
---

## Tried and ruled out
- The third core plugin couldn't be built because pages can't be fetched from the web app. Three options were left open: a CORS-enabled metadata service, a desktop-only Rust fetch, or waiting for the server broker.
- In the code: Plugins live in `plugins/<name>/<version>/` on branch `plugins`. Don't implement the link preview card until the user picks one of the three options.

_From past Claude sessions here, Dec 7._
