---
title: "Window tests must stay clear of the rail's fold width, since nsh versions round a half point differently"
author: Mikko
date: 2026-12-10
branch: port/nsh
id: l-de47c2dd
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/ci.yml"
  - ".github/workflows/nsh-release.yml"
  - apps/desktop-nsh/README.md
  - apps/desktop-nsh/ext/mycel-native/build.rs
  - apps/desktop-nsh/ext/mycel-native/src/fontstore.rs
  - apps/desktop-nsh/src/library/templateWindow.test.tsx
  - apps/desktop-nsh/src/pane/fileViews.test.tsx
  - apps/desktop-nsh/src/pane/windowWiring.test.tsx
  - apps/desktop-nsh/src/preview/panes.test.tsx
  - apps/desktop-nsh/src/preview/preview.test.tsx
---

## Decided
Tests that need the document rail open use a 1400-wide window, not 1280, and the narrow-pane test compares the editor side with NARROW_SIDE instead of exact widths.

## Tried and ruled out
Lowering the fold line to 519: main folds at clientWidth < 520 and the app should match it; at 1280 with main's 256pt sidebar main's rail starts folded too, so the app was right and the tests sat on the edge.

## Watch out
At 1280 the editor side is (1280 - 240 sidebar - 1 handle) / 2 = 519.5pt. nsh 0.8.1 rounded it to 520 (rail open), nsh 0.9.0 to 519 (rail folded), which failed 30 rail tests at once after the upgrade. Any test asserting an exact layout width breaks the same way on the next nsh release.

In the code: apps/desktop-nsh/src/pane/rail.ts NARROW_SIDE; the DESKTOP constant in preview.test.tsx, panes.test.tsx, fileViews.test.tsx, windowWiring.test.tsx, templateWindow.test.tsx.
