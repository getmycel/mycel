# Evaluated options

Technology options that were investigated, with the outcome. Check here before re-researching.

| Option | Area | Outcome | Doc |
|---|---|---|---|
| Slint | Desktop/mobile UI | Not adopted for the main app (no rich-text editing, canvas-only web). Possible later for a companion app. | [slint.md](slint.md) |
| Native Shell (NSH) | Desktop/mobile UI | Not adopted yet, but a serious candidate. Its native `RichEditor` is ProseMirror-style with Tiptap extensions, and a spike rendered our model through Typst natively. The UI would need a rewrite, and custom nodes and collaboration are untested. It is pre-1.0. | [nsh.md](nsh.md) |
| GPUI (Zed) | Desktop UI | Not adopted: desktop-only (a second UI next to web/mobile), no rich-text or block editor, tier-3 plugins couldn't run, unstable API. Possible later for a narrow native tool. | (decided in planning, 2026-11-29) |
| Electron / Capacitor | Shells | Fallback only: switch the desktop shell to Electron if spike (d) shows WebKitGTK is too slow. | `../PLAN.md` |
| Loro | CRDT | Fallback if moving pages in the tree is painful with Yjs. | `../PLAN.md` |
| Tailnet P2P / E2EE relay / mesh | Collaboration & sync | Exploring (2026-12-05). Lean: one peer-symmetric protocol of signed per-author entries (our own envelope; WebSocket first, iroh later), shipped first as an always-on hub on the tailnet. E2EE "sealed" workspaces and a store-and-forward mesh come later on the same protocol. Six prerequisite fixes before any sync. | [collaboration-sync.md](collaboration-sync.md) |
| CodeMirror 6 | Source editor | Adopted (2026-12-07) for the whole-page Typst source mode, highlighted by the engine's own parser. Next: the block editor's raw Typst and math fields. | [source-editor.md](source-editor.md) |
| SQLite | Database | Not chosen. Postgres was picked, ready for a future move to SaaS. | `../PLAN.md` |
