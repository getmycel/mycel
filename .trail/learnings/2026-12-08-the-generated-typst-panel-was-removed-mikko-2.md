---
title: The generated Typst panel was removed; the smoke test reads a hidden dev-only copy
author: Mikko
date: 2026-12-08
branch: main
cost: { minutes: 5, tokens: 20712 }
id: l-f9e9a792
scope: repo
status: active
replaces: l-43dfc4dc
src: agent
touches:
  - apps/web/e2e/csp.ts
  - apps/web/e2e/offline.ts
  - apps/web/e2e/readme-shots.ts
  - apps/web/src/components/editor/EditorPane.vue
  - crates/doc-model/tests/roundtrip.rs
---

## Decided
- The "Generated Typst" disclosure under the editor was removed once the pane's Typst switch showed the source. The smoke test checks the serializer output in about 35 places, so dev builds keep a hidden `.source pre` copy. Production builds leave it out.
- In the code: apps/web/src/components/editor/EditorPane.vue (`v-if="dev"` hidden div). The production-build e2e scripts (csp.ts, offline.ts, readme-shots.ts) wait on the editor text "A live plugin" to know the IEEE sample is open.
- When bringing another session's branch up to date for a release, merge origin/main into it rather than rebasing, because that session owns the branch's history and a rebase would invalidate its copy.

## Watch out
- Run `bun run build:wasm` after pulling Rust doc-model changes before running the smoke test. A stale local engine made the tables step time out (the table showed in the editor but never reached the generated Typst), which looked like a regression and wasn't.
- The doc-model round-trip test fails with a diff on documents the branch never touched, because it compares against JSON that the editor's `bun test` writes into an ignored folder, and in a worktree that hasn't run `bun test` since main moved, that JSON is stale (seen on 2026-12-08 with calmly-touying on the import branch; files dated Dec 6). This is the same trap as a stale local WASM engine making the smoke test fail.
- In the code: packages/editor/test/fixtures/tiptap-out/ (gitignored), read by crates/doc-model/tests/roundtrip.rs `tiptap_output_should_serialize_like_the_original`. Fix: `bun install && bun run fixtures && (cd packages/editor && bun test)`, then rerun cargo test; it passed 60/60 after that.
