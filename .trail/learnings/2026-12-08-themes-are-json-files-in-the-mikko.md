---
title: "Themes are JSON files in the repo's themes folder, applied as inline properties on the page root"
author: Mikko
date: 2026-12-08
branch: t3/start-theming
cost: { minutes: 5, tokens: 44644 }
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
- Before starting the web dev server (apps/web/vite.config.ts, `bun run dev`), check who already listens on 5174: in a worktree setup it is often another session's server, from another checkout. Leave it running and give yours its own port with MYCEL_PORT.

## Tried and ruled out
- Mixing Latte's yellow/green/sky toward Latte's text colour: they turned muddy.
- Starting a second dev server in the same checkout on another port: Vite 8 refuses ("Found another Vite dev process for this project"), whatever the port. Use the one already running from that checkout instead.

## Watch out
- The dev server doesn't watch folders outside the app by itself. Without the watch plugin, a new theme file stayed out even after a browser reload.
- Anything that differs between light and dark must come from the theme, never from @media (prefers-color-scheme): the theme can be dark on a light OS.
- In the code: apps/web/src/theme-files.ts (THEME_COLORS, parseThemeFile), src/themes.ts (the glob), vite.config.ts watchThemes, test/themes.test.ts (KNOWN lists Mycel Light's inline code, below 4.5:1 before this work).
- A free 5174 can be taken between your check and your start; read the server's log before assuming yours is up.
- The desktop shell (apps/desktop-mobile/src-tauri/tauri.conf.json devUrl) only talks to 5174, so it can't run for a branch while another checkout holds that port.
- In the code: ss -ltnp | grep 51 lists the dev ports; readlink /proc/<pid>/cwd says which checkout a server belongs to.
