---
title: "an NSH app can't take a --thumbnail command-line mode"
author: Mikko
date: 2026-12-10
branch: port/nsh-native
id: l-59dfb9a6
scope: repo
status: active
src: agent
touches:
  - apps/nsh-spike/PARITY.md
  - apps/nsh-spike/ext/mycel-native/src/bundle.rs
  - apps/nsh-spike/src/native/native.test.ts
  - apps/nsh-spike/ext/mycel-native/src/workspace.rs
---

## Ruled out
Main's `mycel-app --thumbnail <in> <out> [size]` (thumbnail.rs) has no NSH counterpart: the packaged binary's `main` is NSH's runner (`nsh-linux-app` `main` -> `setup` -> `run_app`), which reads `nsh/app.json` and starts GTK without handing argv to app code. With `singleInstance` a second launch is passed to the running app (`Application.on("secondInstance")`), and a first launch's arguments reach JS only as `openFiles` paths, with the window opening. JS's `process` module has no argv either.

Why it matters little: the .mycel files the NSH app writes already carry `.mycel/thumbnail.png` stored (bundle.rs `THUMBNAIL`), which is all main's thumbnailer reads, so main's installed thumbnailer works on them. A real mode needs an NSH hook for a headless command-line run, or a separate small binary plus a `.thumbnailer` file NSH packages don't ship.

## Watch out
In `nsh-vue test` the `System` handed to a Rust module call has `data_dir: None`, so anything that opens the workspace (`workspace(&sys)` in ext/workspace.rs: `Pages.*`, the stores, the recent list file) is refused with "this app has no data folder" before reaching its own checks. A TS test of such a call can only prove the facade reaches Rust (not NotNative); test the behaviour in Rust on an `Opened` built from `Store::in_memory()` (`empty_workspace()` in workspace.rs tests), as `set_page_attrs`/`edit_page` are.
