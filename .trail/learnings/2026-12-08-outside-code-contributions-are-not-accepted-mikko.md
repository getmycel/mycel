---
title: Outside code contributions are not accepted until a CLA or DCO is chosen
author: Mikko
date: 2026-12-08
standing: true
id: l-dc218bf4
scope: repo
status: active
src: init-review
touches:
  - CONTRIBUTING.md
---

## Decided
- The app is AGPL, so relicensing later would need a CLA. Until the licensing choice is made, outside pull requests are closed automatically and people are pointed to issues.
- In the code: Don't suggest or accept external PRs. The workflow `outside-prs.yml` closes PRs from non-collaborators and points to CONTRIBUTING.md. Direct contributors to open an issue instead.

_From this repo's docs._
