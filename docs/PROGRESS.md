# Progress log

A running handoff log. **Read this first when resuming work** (any agent, any day), then
`docs/PLAN.md` for the full design. Update it at the end of every work session: what
changed, what's next, and gotchas found.

## Current status (2026-11-29)

Milestone 0 (spikes):

| Spike | Status | Notes |
|---|---|---|
| (a) Typst compile with our World, virtual `@mycel/sdk`, async fetch → recompile | ✅ done (native **and WASM in a Web Worker**) | `crates/typst-world`, `crates/engine-wasm`, `packages/engine`, `apps/web`. The browser demo recompiles in about 5–8 ms after an edit. |
| (b) Tiptap ↔ `.typ` round trip | ✅ done | `crates/doc-model` (Rust) and `packages/editor` (Tiptap schema). Rendering stays identical for ~96% of sampled Universe templates. |
| (c) Tauri 2 Android build runs the WASM worker | ✅ passed (uncommitted) | Emulator x86_64 debug APK: editor + preview, compile ≈3 s incl. Universe package |
| (d) Typing latency at 5,000 blocks, WebKitGTK vs Chromium; native vs WASM compile | ✅ passed (uncommitted) | See "Spike (d) results" |

### Done
- The repo was renamed from `wip-name-1` to `mycel`, with git initialized and the remote set to `git@github.com:getmycel/mycel.git`.
  - The GitHub *repo* doesn't exist yet; only the org does. Nothing is committed yet.
- Cargo workspace on Typst **0.15.1**, with workspace lints per rust-best-practices (`AGENTS.md`).
- `mycel-world`:
  - In-memory `World` with a project, packages (`.tar.gz` or individual files), embedded fonts, and `today`.
  - The virtual `@mycel/sdk:0.1.0` package (`crates/typst-world/sdk/lib.typ`) provides `request`, `request-bytes`, `current-page`, `current-user` and `when-ready`.
  - Missing resources and packages become `Request`s; the host resolves them and recompiles.
  - `Engine` turns a compile into SVG pages and diagnostics (file and byte range), and exports PDF.
- `examples/repo-card.typ` compiles the **unmodified `@preview/charged-ieee:0.1.4`** template together with a live GitHub API card:
  `cargo run -p mycel-world --release --example compile -- examples/repo-card.typ out.pdf`.
  Three passes: fetch the package, fetch the HTTP data, done. Warm passes take about 3–6 ms in release.

- `mycel-doc-model`:
  - **Block model** (`model.rs`) shaped like Tiptap JSON.
  - **Serializer** (`serialize.rs`): blocks → `.typ`, plus a span map from block to byte range.
  - **Importer** (`import.rs`): `.typ` → blocks, keeping unknown syntax as `rawTypst`/`rawInline`.
  - **Tests:** `tests/roundtrip.rs` has unit tests, a proptest (200k cases pass, `PROPTEST_CASES=…`) and *semantic* checks (it compiles both versions and compares the SVGs).
  - **Template gate:** `examples/templates.rs` does import → serialize → render-compare on Universe templates.
    - The 40 hand-picked templates all pass (`clear-iclr` is broken upstream).
    - A sample of 131 (every 7th of 917): about 121 of 126 compiling templates are identical. 5 don't compile even unmodified on Typst 0.15.
- `@mycel/editor` (Bun):
  - The Tiptap 3 schema in `packages/editor/src/schema.ts`: StarterKit, tasks, image, and the custom nodes `mathBlock`, `mathInline`, `rawTypst`, `rawInline` and `functionBlock`.
  - Global block attributes `id`/`tight`/`label`, and a doc attribute `template`.
  - `bun test` checks that every fixture passes ProseMirror `check()` and is preserved.
  - Tiptap's output JSON serializes to byte-identical `.typ` (cargo test `tiptap_output_should_serialize_like_the_original`).
  - Regenerate the fixtures with `bun run fixtures`.

- `mycel-engine-wasm` + `@mycel/engine`:
  - The wasm-bindgen API is `WasmEngine`, `blocksToTypst` and `typstToBlocks`. Results cross the boundary as JSON strings.
  - Built with `bun run build:wasm` (cargo profile `wasm`, then the wasm-bindgen CLI 0.2.130, which must match the crate's `=0.2.130` pin).
  - **Size:** 24 MB raw, about 6 MB brotli. Fonts are *not* embedded; they're loaded at runtime (`bun run fonts` copies the defaults).
  - `MycelEngine.compileSettled()` is the host loop: compile, fetch (deduplicated, in parallel), recompile, with an `onPass` callback for progressive preview.
  - `bun test` in `packages/engine`: 6 tests against the real WASM module.
- `apps/web` (Vue 3 + Vite 8 + Tiptap 3) demo:
  - The editor sits next to the live SVG preview, with Edit, Split and Preview modes.
  - The engine runs in a module worker. Compiles are debounced (120 ms), and stale results are dropped by sequence number.
  - Universe packages go through the Vite dev proxy at `/universe`.
  - The preview wrapper `main.typ` adds `show "[ ]"/"[x]"` checkbox rules and includes `/doc.typ`, so the exported `.typ` stays clean.
  - Run `bun run dev`, then `bun run smoke` (puppeteer-core with `/usr/bin/chromium`: waits for the compile, types, checks the recompile, takes screenshots).
  - Measured: first compile about 1.1–1.6 s, including the template download and the GitHub request; after an edit, 5–8 ms.
- `docs/options/`: evaluated technology options (Slint and GPUI not adopted, see `slint.md`).

### Decisions made during implementation
- Resource keys are the **hex-encoded JSON descriptor**, so each key is one valid Typst path segment. The paths are `/r/<kind>/<hex>` and `/r/<kind>-body/<hex>`.
- Errors that only mean "package is being downloaded" are hidden from diagnostics.
- **Tasks** serialize as `- [ ] text` / `- [x] text`, which is plain Typst text and portable. The Mycel preview can add `show "[ ]": …` rules for real checkboxes.
- The CRDT is the source of truth, not `.typ`. `.typ` is derived output, plus input for *import*.
  - Round trips must preserve **semantics**.
  - Normalizations are fine: empty paragraphs dropped, whitespace collapsed.

- **`tight`** block attribute: the source had a single newline after the block, not a blank line. In Typst that is *one paragraph* (`#edu(..)` + newline + text), so it must be preserved.
- **`label`** block attribute: `= Heading <intro>` and `$ … $ <eq>`.
- **`inline`** on a `functionBlock`: the body was on one line (`#align(right)[text]`) and must stay there, because multi-line bodies add whitespace.
- **Shorthands** (`~`, `--`, `...`) import as the characters they mean (no-break space, en dash, ellipsis). On export, literal `--`/`...` typed by the user get escaped, and a no-break space is written back as `~`.
- **Inline atoms carry marks** (`#link(..)[*#lorem(2)*]`).
- **List item bodies:** the first line stays inline (`- #lorem(10)` isn't a function block).
- **Code marks** combine with other marks (Tiptap's `code` normally excludes all marks).
- **Typst-flavoured typing shortcuts** in `@mycel/editor`, because Tiptap's defaults are Markdown:
  - `= `…`====== ` at the start of a paragraph → heading level 1–6 (Markdown `# ` still works).
  - `*x*` → bold and `_x_` → emphasis, as in Typst. In Markdown a single `*` means italic.
  - `+ ` → numbered list.
  - Text typed *without* the shortcut stays literal, and the export escapes it (`\==`). That's intended.
- Tiptap's `setContent` doesn't set document attributes. Set the `template` attribute with `tr.setDocAttribute`.
- The web app pins TypeScript ~5.9: `vue-tsc` doesn't support TypeScript 7 (the native compiler) yet.

### Spike (d) results (2026-11-29)
Bench mode: open the demo with `?bench=N` (`apps/web/src/bench.ts`). It generates N blocks, times the
compile, then types 200 characters via `execCommand("insertText")` (60 ms apart) and times each one until
the next paint. Results are appended to `apps/web/bench-results.jsonl` by a dev-only Vite middleware.
Chromium: `bun e2e/bench.ts 5000` (optional `STYLE=<css>` injects CSS). WebKitGTK: in `apps/desktop-mobile`,
`cargo tauri dev --config '{"build":{"devUrl":"http://localhost:5174/?bench=5000","beforeDevCommand":""}}'`.

| 5,000 blocks (411 KB .typ) | Chromium 158 (headless) | WebKitGTK 2.54 (Tauri) |
|---|---|---|
| Keystroke p50 / p95, before fix | 78 / 129 ms | not measured |
| Keystroke p50 / p95, with `contain: strict` | 23 / 26 ms (frame-pacing floor; 100 blocks also 23) | 7 / 19 ms, one 2.4 s stall |
| JS work per keystroke p50 | 2.7 ms | 2 ms |
| WASM compile cold / warm | 815 / 497 ms | 796 / 547 ms |
| `getJSON` + `structuredClone` per render | 15 + 13 ms | ≈1 ms timer resolution |

Native compile of the same file (process + fonts + PDF): ≈420 ms, so WASM is roughly 2× slower.
- **Cause of the slow typing:** each keystroke re-laid out the preview pane (hundreds of SVG pages).
  `contain: strict` on `.editor-pane`/`.preview-pane` fixes it; `content-visibility` on blocks doesn't help.
- **Open:** the single 2.4 s stall in WebKitGTK is unexplained (GC? the render landing?). Investigate
  before trusting WebKitGTK p99. Compiles of ~0.5 s at this size argue for incremental/partial rendering
  later. The Tauri desktop debug build peaks at ~6 GB, so run it in a capped scope.

### Gotchas
- In Typst markup, a method chain inside `#let` does **not** continue onto the next line. Wrap it in `{}`.
- `*`/`_` only toggle strong/emph at word boundaries (lexer `in_word`). Mid-word marks need `#strong[..]`.
- Balanced `[`/`]` in markup are text; an unbalanced `]` is an error.
- The dev machine has about 2 GB of free RAM while building, so use `-j 6`. A release build of typst takes about 2 minutes.
- **Memory:** OOM crashes the terminal (happened twice). Run the emulator headless inside a capped scope:
  `systemd-run --user --scope -p MemoryMax=8G -p MemorySwapMax=2G --unit=mycel-emu ~/Android/Sdk/emulator/emulator -avd Medium_Phone -no-window -gpu swiftshader_indirect -memory 2048 -cores 2 -no-snapshot-save -no-audio -no-boot-anim`
  (~5.3 GB idle, ~7.3 GB with the app; 4.5/6 GB caps were too low). Never build while it runs. The real Pixel 10a (arm64, adb wifi) needs `--target aarch64`.
- mobile-mcp addresses the emulator by AVD name (`Medium_Phone`), not `emulator-5554`.
- A first-boot LTE→Wi-Fi switch can fail the package fetch (`ERR_NETWORK_CHANGED`); relaunching the app fixes it.
- TeX Gyre fonts used by some templates aren't embedded (only a warning, with a fallback). The planned font store will fix this.

### Known issues
- 5 sampled templates still render differently after the round trip: `chribel`, `dialtone-fax`, `ransom`, `simple-academic-cv`, `ufscholar`.
  - Reproduce with `cargo run -p mycel-doc-model --release --example templates -- <names>`, then diff `/tmp/mycel-<name>.orig.typ` against `/tmp/mycel-<name>.typ`.
- Comments *inside* function arguments are dropped on import. This is harmless for rendering.
- Multi-line arguments are reformatted onto one line.

## Next steps
1. Commit spike (d): bench mode (`apps/web/src/bench.ts`, `e2e/bench.ts`, Vite sink), the `contain: strict` fix, and Vite pinned to port 5174 (`strictPort`, matching Tauri `devUrl`). Then look into the WebKitGTK 2.4 s stall.
2. Editor UX: a slash menu (template functions → function blocks), editing function-block args, inline editors for math and raw Typst, and click-to-block in the preview (span map + `jump_from_click`).
3. Fix the known template issues above. Consider `wasm-opt` (binaryen isn't installed) to shrink the WASM.

### Web guidance applied (modern-web-guidance skill)
- `dark-mode`: `light-dark()` tokens with a `prefers-color-scheme` fallback, plus `accent-color` and `scrollbar-color`.
- `component-specific-light-dark-theme`: preview pages use `color-scheme: only light`.
- `toolbar`: the view-mode switcher is `role="toolbar"` + `focusgroup` with a roving-tabindex fallback, using `aria-pressed`. The status live region sits outside the toolbar.
- `form-factor-adaptation`: target sizes of 24 px (44 px on coarse pointers), safe-area insets with `viewport-fit=cover`, and `text-wrap` rules.
- The smoke test also checks keyboard navigation of the toolbar and takes a dark-mode screenshot.
