---
title: "An nsh-vue watch's first reading runs after onMounted; nsh 0.9 builds ext crates elsewhere"
author: Mikko
date: 2026-12-10
branch: port/nsh-preview
id: l-308d1831
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/src/editor/Editor.vue
  - apps/desktop-nsh/Workspace.vue
  - apps/desktop-nsh/ext/mycel-native/Cargo.toml
---

## Watch out
- In nsh-vue, `watch` and `onMounted` are both NSH effects that run after setup, in the order they were made. A watch made after `onMounted` takes its first reading only once `onMounted` has run. If the mount changes what the watch reads, the watch's baseline is already the new value and its callback never runs. The second pane's editor was made read-only (`sideEditable` needs both editors' bridges, and its own bridge registers in `onMounted`), and `Editor.vue`'s watch of `editable` saw `true` from the start, so typing in a mirrored pane did nothing. When a watch syncs an object created from a prop at setup, make it `immediate`.
- nsh 0.9.0 (installed 2026-12-10): a crate whose `nsh-core` doesn't match the CLI's version is built from a manifest copied to `.nsh/rust/app-crates/`. There, `CARGO_MANIFEST_DIR` is no longer `ext/mycel-native`: `include_dir!("$CARGO_MANIFEST_DIR/../../../../core/plugins")` fails, and build.rs silently finds no font store. Keep `nsh-core` at the CLI's version.
- In headless runs, "Error: not a function at untracked (native) at __setup" means the nsh-vue compiler and the runtime in nsh.lock don't match: the compiler emitted `__setup(__props, fn)` for a runtime whose `__setup` takes one argument.
