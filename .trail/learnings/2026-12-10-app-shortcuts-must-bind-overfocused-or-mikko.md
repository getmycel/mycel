---
title: "App shortcuts must bind overFocused, or the block editor swallows them; read the window while rendering"
author: Mikko
date: 2026-12-10
branch: port/nsh-library
id: l-5648f686
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/src/shell/commands.ts
  - apps/desktop-nsh/src/dialogs/windowCommands.ts
  - apps/desktop-nsh/src/shell/shortcuts.test.tsx
---

## Decided
- Every registered command's keys are bound with `overFocused: true`. Without it, once the block editor (nsh/base RichEditor) has the keyboard focus, Ctrl+P, Ctrl+O, Ctrl+Alt+P and the other app shortcuts never reach the keymap (verified headless: the palette stayed shut after a press in the editor). Main's window keydown listener runs them whatever the editor did, so the app winning matches main.
- Close Window takes the WindowRef read while the window's component renders. `currentWindow()` called from a key's, a menu's or a close button's handler throws ("call it while rendering"), so Ctrl+W, File > Close Window and the close button silently did nothing on Linux and Windows.

## Watch out
- Ctrl+Q can't be bound (NSH reserves it); it arrives as `Application.on("quitRequest")`. Headless, pressing it does nothing: drive `app.quitRequest()`.
- Headless Linux moves Tab between views, but real Linux doesn't (NSH `focusable`: Tab moves only on macOS and the web). A Tab test on platform "linux" proves nothing for Linux; write it for macos and web.
- `accessibility().pressed` is the string "true"/"false", not a boolean.

In the code: apps/desktop-nsh/src/shell/commands.ts (startCommands), apps/desktop-nsh/src/dialogs/windowCommands.ts (useWindowCommands, closeWindow(win)), apps/desktop-nsh/src/shell/shortcuts.test.tsx.
