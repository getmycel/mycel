---
title: Smoke test already fails on main at the pane-sync step
author: Mikko
date: 2026-12-08
standing: true
id: l-40852ca3
scope: repo
status: active
src: init-sessions
touches:
  - apps/web/e2e/smoke.ts
---

## Watch out
- The two-panes-sharing-a-document step ("Both panes edit one Y.Doc") times out on main before any branch work, which hides the later steps and confuses baselines. The link-bubble and format-bubble steps also failed often on main until 2026-12-08: a selection race, fixed on branch `feat/ux-review` (`dispatchMeta`).
- In the code: Before judging a change, run `apps/web/e2e/smoke.ts` on main for a baseline. Known failure: the pane-sync step (~line 1670, the `editIn` calls). Use a temporary copy that skips it to reach later steps, and never commit the skip.

_From past Claude sessions here, Dec 7._
