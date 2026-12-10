---
title: "Alt alone can't be heard while an editor has the keyboard"
author: Mikko
date: 2026-12-10
branch: port/nsh-native
id: l-df1cfa73
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/src/shell/menuBar.ts
  - apps/desktop-nsh/PARITY.md
---

## Tried and ruled out
Wiring the menu bar's Alt peek (main's useMenuBar: Alt down and up with nothing between shows a hidden bar once) on a view's onKeyDown/onKeyUp. They do report Alt alone (nsh-platform-linux 0.8.1 keyboard.rs names Alt_L/Alt_R "Alt"), but key_focus.rs and keyboard.rs `released` skip the notify when `native_owns` the focused view (ViewKind::Input, WebView, Native, Video), and both editors, nsh-base's Editor and RichEditor, type through an invisible `input()` at the caret. So Alt would peek only with the focus outside every editor and text field, which is not main's behaviour (its window listener hears every key), and it was left unwired.

## Watch out
`keymap` can't bind a modifier alone; `Menu.setMenuBar("autoHide")` peeks on Alt only for a bar NSH draws itself (GPUI), not the app's own AppMenuBar. The one window-wide modifier signal, onMouseMove repeated on a modifier change (input.rs `modifiers_changed`), needs the pointer over the window and can't tell Alt alone from Alt with another key. A headless test of a raw key on a view says nothing about this: the native input's ownership is the Linux backend's.
