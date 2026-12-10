---
title: "a command-line mode in an NSH app runs from the native module; the test runner has no data folder"
author: Mikko
date: 2026-12-10
branch: port/nsh-native
id: l-59dfb9a6
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/PARITY.md
  - apps/desktop-nsh/ext/mycel-native/src/thumbnail.rs
  - apps/desktop-nsh/ext/mycel-native/src/lib.rs
  - apps/desktop-nsh/src/native/native.test.ts
  - apps/desktop-nsh/ext/mycel-native/src/workspace.rs
---


## How it works here
NSH has no command-line hook, and the packaged binary's `main` is generated (`.nsh/rust/linux-app/main.rs`): it calls `set_ui_sets(vec![nsh_base::registry(), set_app_mycel_native()])` and only then `nsh_linux_app::main()`, which starts GTK and does the `singleInstance` hand-over. `set_app_mycel_native()` runs the crate's `#[native_module] fn native` at once (nsh-macros `native_module.rs`). So `native()` is the one place a command-line mode can run before any window opens and before a second launch is passed to a running Mycel: `thumbnail::run_if_asked()` (main's `--thumbnail <in> <out> [size]`) checks `args_os`, does its work and calls `process::exit`. JS can't do it: the `process` module has no argv, and a first launch's arguments reach JS only as `openFiles` paths. The headless test runner builds the set the same way, so `target/debug/nsh-app-mycel-native-test --thumbnail a.mycel a.png` tries it without packaging.

## Watch out
In `nsh-vue test` the `System` handed to a Rust module call has `data_dir: None`, so a call that opens the workspace (`workspace(&sys)` in ext/workspace.rs: `Pages.*`, the workspaces) is refused with "this app has no data folder" before reaching its own checks. A TS test of such a call can only prove the facade reaches Rust (not NotNative); test the behaviour in Rust on an `Opened` built from `Store::in_memory()` (`empty_workspace()` in workspace.rs tests), as `set_page_attrs`/`edit_page` are. (The recent list isn't refused: without a data folder it is kept in memory.)
