---
title: "Merge main into a feature branch while working; rebase once, just before merging"
author: Mikko
date: 2026-12-08
standing: true
id: l-8ab6d7dc
scope: repo
status: active
src: init-sessions
---

## Decided
- Several sessions work at once in their own worktrees, so a branch's history is rewritten only by its owner and only once: merging `origin/main` in keeps others' copies valid while work goes on. PR #2's conflicts were resolved by a rebase with a lease-pinned force push, before this rule (AGENTS.md, "Parallel work in worktrees").
- In the code: While working, `git merge origin/main`. Just before merging, rebase once and `git push --force-with-lease=<branch>:<oldsha>` to origin and home. Commit with `-s` (DCO required). In a fresh worktree run `bun run fonts` before building WASM.

_From past Claude sessions here, Dec 8._
