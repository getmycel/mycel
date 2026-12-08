---
title: The ilm template already fails the template round-trip gate on main
author: Mikko
date: 2026-12-08
branch: t3/block-editing-missing-features
cost: { minutes: 1, tokens: 1013 }
id: l-928373c0
scope: repo
status: active
src: agent
touches:
  - crates/doc-model/examples/templates.rs
---

## Watch out
- The template gate (`crates/doc-model/examples/templates.rs`, run with `-- charged-ieee ilm`) reports `FAIL ilm:3.1.0 — rendering differs`. It failed the same way with the new table-block import (`crates/doc-model/src/import/table.rs`) switched off, so a change isn't to blame for it. charged-ieee passes.
- In the code: the serialized source is written to /tmp/mycel-ilm.typ. Its tables sit inside `#let`, so they aren't table blocks.

## Tried and ruled out
- Blaming the table blocks: with the recogniser in `code_expr_block` disabled for one run, ilm still differs.
