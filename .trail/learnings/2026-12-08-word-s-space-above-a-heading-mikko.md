---
title: "Word's space above a heading at a page top must be written as explicit spacing"
author: Mikko
date: 2026-12-08
standing: true
id: l-eca35108
scope: repo
status: active
src: init-review
touches:
  - crates/convert/src/docx.rs
---

## Watch out
- Typst drops weak spacing at the top of a page, but Word keeps a heading's space above after a page or section break. So the converter has to emit it explicitly to match Word.
- In the code: In `crates/convert/src/docx.rs`, emit `#v(..)` for a heading's space-before at a page top and for a lone empty paragraph there. Don't rely on Typst's weak spacing. Tests: `a_heading_after_a_page_break_should_keep_its_space_above`, `a_lone_empty_paragraph_at_the_top_of_a_page_should_stay`.

_From PR #2 here, Dec 8._
