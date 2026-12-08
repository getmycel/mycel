---
title: "After a merge that adds packages, reinstall and restart the dev server before taking README screenshots"
author: Mikko
date: 2026-12-08
branch: t3/readme-themes
cost: { minutes: 6, tokens: 105889 }
id: l-e1af8685
scope: repo
status: active
src: agent
touches:
  - README.md
  - docs/images/editor.png
  - docs/images/gallery.png
  - docs/images/mobile.png
  - docs/images/split-catppuccin.png
  - docs/images/split-dark.png
  - docs/images/split.png
  - apps/web/e2e/readme-shots.ts
---

## Decided
- README screenshots come from the screenshot script, never by hand. It retakes every image in one run, so take them into a scratch folder first, look at them, then copy them into the docs images.
- The script picks a colour theme by writing the stored theme choice and reloading the page, then waits until the page root reports that theme before it takes the shot.

## Watch out
- If a merge adds a package (the table blocks added @tiptap/extension-table), a running dev server can't resolve it. The screenshot script then just times out waiting for "Compiled in", with no hint of the cause. The real error is in the dev server's log. Run `bun install`, then restart the dev server: it doesn't pick up a newly installed package on its own.

In the code: apps/web/e2e/readme-shots.ts (`bun e2e/readme-shots.ts [url] [dir]`, docs/images by default); theme choice key `mycel:theme`, e.g. {"mode":"catppuccin-mocha"}; wait on document.documentElement.dataset.theme.
