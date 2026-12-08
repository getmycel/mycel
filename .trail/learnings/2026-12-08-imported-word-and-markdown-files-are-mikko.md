---
title: "Imported Word and Markdown files are always copied, never linked to the original"
author: Mikko
date: 2026-12-08
standing: true
id: l-243aa014
scope: repo
status: active
src: init-review
---

## Decided
- The import menu was designed so converted files become independent pages. Linking to the source file was not chosen.
- In the code: When adding import paths for converted kinds (Word, Markdown), always import as a copy. Keep one Import menu item per kind, with the file chooser offering only that kind.

_From PR #1 here, Dec 6._
