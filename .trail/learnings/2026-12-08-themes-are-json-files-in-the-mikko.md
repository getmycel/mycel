---
title: "Themes are JSON files in the repo's themes folder, applied as inline properties on the page root"
author: Mikko
date: 2026-12-08
branch: t3/start-theming
cost: { minutes: 4, tokens: 43268 }
id: l-567baefb
scope: repo
status: active
replaces: l-a9e627f5
src: agent
touches:
  - apps/web/src/components/dialogs/settings/SettingsDialog.vue
  - apps/web/e2e/smoke.ts
  - docs/PROGRESS.md
  - apps/web/src/theme-files.ts
  - apps/web/src/themes.ts
  - apps/web/src/composables/useTheme.ts
  - apps/web/test/themes.test.ts
  - themes/theme.schema.json
  - themes/README.md
  - apps/web/vite.config.ts
---

## Decided
- Each theme is a JSON file under the repo-level themes/ folder: themes/<name>.json, or themes/<family>/<name>.json for a family. Its id is its path, which is what a device remembers.
- The app bundles them at build time with import.meta.glob. Parsing and checking live in a module without Vite, so bun tests read the folder themselves.
- The chosen theme is applied as inline custom properties on <html> before mount. Inline properties win over style.css's :root rules, so style.css keeps Mycel's light/dark defaults for the frame before the script and for /embed. There's no inline script for first paint: the desktop CSP is script-src 'self'.
- Catppuccin Latte colours used as text are darkened in OKLCH until 4.5:1; the dark flavours are the exact palette. The test enforces 4.5:1 for every file.

## Tried and ruled out
- Mixing Latte's yellow/green/sky toward Latte's text colour: they turned muddy.

## Watch out
- The dev server doesn't watch folders outside the app by itself. Without the watch plugin, a new theme file stayed out even after a browser reload.
- Anything that differs between light and dark must come from the theme, never from @media (prefers-color-scheme): the theme can be dark on a light OS.
- In the code: apps/web/src/theme-files.ts (THEME_COLORS, parseThemeFile), src/themes.ts (the glob), vite.config.ts watchThemes, test/themes.test.ts (KNOWN lists Mycel Light's inline code, below 4.5:1 before this work).
