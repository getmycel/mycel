---
title: "Themes set their colours as inline properties on the page root, and Latte's pastels are darkened for contrast"
author: Mikko
date: 2026-12-08
branch: t3/start-theming
cost: { minutes: 9, tokens: 132648 }
id: l-a9e627f5
scope: repo
status: active
src: agent
touches:
  - apps/web/src/themes.ts
  - apps/web/src/composables/useTheme.ts
  - apps/web/src/main.ts
  - apps/web/src/style.css
  - apps/web/test/themes.test.ts
  - apps/web/src/components/dialogs/settings/ThemeSwatch.vue
  - apps/web/src/components/dialogs/settings/SettingsDialog.vue
  - apps/web/src/commands.ts
  - apps/web/src/App.vue
  - apps/web/src/components/dialogs/AppDialogs.vue
---

## Decided
- A theme is a full set of design tokens in apps/web/src/themes.ts, applied by useTheme as inline custom properties on <html> before the app mounts. Inline properties win over style.css's :root rules, so style.css keeps Mycel's light/dark defaults for the frame before the script runs and for /embed.
- No inline script in index.html for first paint: the desktop CSP is script-src 'self'.
- Catppuccin Latte colours used as text are darkened in OKLCH (same hue and chroma) until 4.5:1 on Mantle; the dark flavours are the exact palette. The test enforces 4.5:1 for every theme.

## Tried and ruled out
- Mixing Latte's yellow/green/sky toward Latte's Text colour to reach contrast: they turned muddy (yellow became brown-grey #7b6351).

## Watch out
- Anything that should differ between light and dark must be a theme token, never @media (prefers-color-scheme): the theme can be dark on a light OS. light-dark() only takes colours, hence the render-filter token.
- /embed doesn't apply the stored theme; it follows the system with Mycel's themes.
- In the code: themes.ts THEME_TOKENS, composables/useTheme.ts startTheme, test/themes.test.ts (KNOWN lists the one pre-existing shortfall, Mycel Light's inline code).
