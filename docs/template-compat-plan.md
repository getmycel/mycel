# Template compatibility and block presentation plan

Written 2026-12-04 by a Fable review of the full Typst Universe template sweep: 937 template packages, newest version each. Three claims were checked in the code before saving: the default-template wrapper in `previewMain`, the empty-join bug in `mycel-plain`, and that header detection skips only whitespace between the import and the show.

**Data:** `~/dev/mycel-template-sweep/` holds `report.md`, `rust.jsonl`, `ui.jsonl`, `passes.jsonl` and `shots/`. It is outside the repo.

**Reproduce:**

```sh
cargo run -p mycel-doc-model --release --example templates -- --all --json rust.jsonl   # engine pass, resumable
bun run dev   # then:
(cd apps/web && bun e2e/template-sweep.ts --out ~/dev/mycel-template-sweep --from ~/dev/mycel-template-sweep/rust.jsonl)
(cd apps/web && bun e2e/template-report.ts)
```

All code paths are relative to the repo root. Sizes: S is up to a day, M is 2–4 days, L is 1–2 weeks.

## Three findings that change the plan

1. **84% of raw blocks are setup, not content.** Of 4,338 raw blocks in compiling starters, 3,628 are setup statements:

   | kind | blocks | templates |
   |---|---|---|
   | comments | 2,049 | 494 |
   | `#show` | 522 | 380 |
   | `#import` | 494 | 466 |
   | `#let` | 367 | 187 |
   | `#set` | 196 | 133 |

   Function calls that stayed raw are only 284 blocks in 99 templates. The main lever is a document setup slot, not new native blocks.

2. **Header detection fails on what sits between the import and the show.** `detect_template` (`crates/doc-model/src/import.rs:63-130`) skips only whitespace there (lines 94-96).

3. **Header-less documents are previewed inside Mycel's default template.** `previewMain` (`apps/web/src/engine-host.ts:74-81`) prepends `mycel-default` whenever `attrs.template` is null. That covers 522 of 870 compiling starters, including about 443 that carry their own `#show:` in a raw block.
   - **Options form:** 517 settled starters show exactly the default template's 10 option fields.
   - **Round-trip metric:** the Rust check compiles without this wrapper, so "94% identical" does not describe what the app shows for 60% of starters.

## Part A — Template compatibility, ranked by templates unblocked per unit of work

### A1. Compile pass cap (S, 28 templates fully broken)

- **Problem:** `compileSettled` stops at `maxPasses = 10` (`packages/engine/src/index.ts:722-734`). The status then reads "Fetching N…" forever (`apps/web/src/composables/useEngineClient.ts:381-384`).
- **Evidence:** 25 of the failing templates need 12–18 passes (spicky 18, sdu-touying-simpl 17, modern-xmu-thesis 16); controls need 2–3. Three failures weren't re-measured: universal-tongji-thesis, unofficial-ouc-bachelor-thesis, unofficial-tyut-thesis.
- **Change:**
  - Loop while the request set changes, with a safety cap near 40.
  - If it stops with requests left, show "Couldn't load X, Y · Retry" instead of a busy status.
  - Optionally, prefetch the `@preview/…` imports of each fetched package in the same round (M).
  - `templateStarter` has the same `maxRounds = 10` (`index.ts:685`).
- **Possibly the same class:** the 5 Rust-side "requests did not settle" starters (modern-sjtu-thesis, starchy-junia and others).
- **Metric:** "Failed in the app" 28 → 0, with settle time p90 unchanged.

### A2. Stop wrapping documents that bring their own template (S, up to 522 starters, 7 of the 15 in-app diagnostics)

- **Problem:** finding 3 above. The wrapper sets page margins, Inter, `par(leading: 0pt)`, heading sizes and list markers around a template that never expected them.
- **Evidence, verified by reading the sources:**
  - **adaptable-pset, nova-pset:** showybox 2.0.2 `showy.typ:171-175` reads an undefined `margin` whenever `page.margin != auto`. The wrapper sets a margin, so the latent bug fires.
  - **free-cv:** `type none has no method trim`. `mycel-plain` in `apps/web/src/preview-checkboxes.typ` joins an empty array, which gives `none`, and `mycel-is-task` then calls `.trim()` on it. This file wraps every document, templated or not.
- **Evidence, hypothesis only:**
  - **vocabulo:** divide by zero; `css-lines` divides by `text.size`.
  - **tum-tastic-thesis:** divide by zero inside algo; the wrapper sets leading to 0pt.
  - **minimal-thesis-luebeck:** unexpected argument.
  - **badformer:** cetz panic.
- **Change:**
  - Skip the default template when the document has a top-level `#show:` everything-rule or a `#set page(...)`. The importer can set a flag for this.
  - Make `mycel-plain` return `""` for an empty join.
  - Hide the default options form for such documents.
- **Metric:** in-app diagnostics 15 → about 8. Add a sweep column comparing the app's page count to Rust's.

### A3. Template header: ordered preamble (M, header 40% → about 75%)

What each unrecognised starter needs, as a cumulative estimate:

| relaxation | starters gained | header share |
|---|---|---|
| today | — | 348 (40%) |
| comments between import and show | +82 | 430 (49%) |
| more `#import`s | +86 | 516 (59%) |
| `#let` | +84 | 600 (69%) |
| `#set` and selector `#show` | +50 | 650 (75%) |
| `as` alias, bare or renamed imports with `pkg.tpl.with(..)` | +54 | 704 (81%) |
| closure `doc => tpl(doc, ..)` | +37 | 741 (85%) |
| let-bound `#let (doc, ..) = documentclass(..)` then `#show: doc` | +23 | 764 (88%) |
| plain call, spread, other | +27 | 791 (91%) |
| no top-level `#show:` at all | — | 79 stay out |

- **Examples by first failing gate** (the first thing that stops detection; the table above counts every relaxation a starter needs, so the numbers differ):
  - Comment: 186 (abntly, medieval-resume, quati-curriculum).
  - Second import: 138 (bamdone-aiaa, fancy-uc3m-thesis).
  - `#let`: 68 (acorn-resume).
  - `#set`: 37 (ilm, agregyst).
  - Alias: 25 (cellpress-unofficial).
  - Closure: 16 (awesome-mff-cuni).
- **ilm is the worked example.** `#set text(lang: "en")` sits between its import and show. That is why the editor shows a chip, a raw `#set`, and then the title page as a raw block's crop.
- **Change:**
  - Add an ordered `preamble: Vec<String>` to `Template` (`crates/doc-model/src/model.rs:115-126`), holding the statements between import and show verbatim.
  - Write it back in place in `serialize.rs:152-175`.
  - Resolve the template name against every import in the preamble.
- **Why order must be kept:** a `#let` feeds the `.with(..)` arguments, and a `#set` before the show scopes differently from one after it.
- **Second `#show:` rule:**
  - 34 recognised headers still have a raw `#show:` block.
  - 15 recognised headers have an empty options form. In abiding-ifacconf, `#show: ifacconf-rules` wins over the real `ifacconf.with(..)`; butterick-resume is similar. The cause for geonotes and flow is unknown.
  - Pick the show that has arguments as primary.
- **Metric:** `has_template_header` up, round trip identical not below 820. Projected raw share if the preamble leaves the block flow:

  | bucket | today | projected |
  |---|---|---|
  | mostly raw | 321 | about 104 |
  | native | 243 | about 446 |
  | theses mostly raw (of 252) | 125 | 44 |
  | slides mostly raw (of 111) | 42 | 9 |

### A4. Later header forms (M each)

- **Aliased and bare imports (+54):** done 2026-12-05 (headers 715 → 750; `Template.module`).
- **Closures (+37):** done 2026-12-05 (headers 750 → 785; `Template.closure`). Left out: 4 starters with a setup call before the show (`counter(..).update`, `register-glossary`, campanile's `signature(..)` page), meppp's parenthesized import `#import ("@preview/meppp:0.2.3"): *`, and the closures over local functions (academicv, imprecv) or `documentclass` results (tntt, simple-handout).
- **`documentclass` family (+23):** done 2026-12-06 (headers 785 → 812; `Template.class`; all 21 `documentclass` starters plus 6 with the same `#let (..) = f(..)` shape). Comments around header arguments are kept now (`FnArg.comments`/`note`, `Template.argsEnd`). Left out: closures over the results (tntt, simple-handout) and a `#let` with a comment after it on its line.

### A5. Starter files (S, 7 of the 15 diagnostics, 48 multi-starter packages exposed)

- **Sibling starters dropped (5: kzn-ma, mtt-thesis, tlacuache-thesis-fc-unam, tudelft-thesis-novanext, vienna-tech).**
  - `starters()` treats any top-level `.typ` that imports the package and has a `#show:` line as another starter (`crates/typst-world/src/template.rs:60-70`).
  - `template_starter_for` then leaves those files out (`template.rs:133-178`).
  - Verified for vienna-tech: `sections.typ` imports the package and has `#show: codly-init.with()`, and the Files panel lacks it.
  - Fix: never drop a file the chosen entrypoint mentions, or carry all files.
- **Entrypoint renamed (2: min-manual, thyme).** The starters refer to their own file (`read("manual.typ")`, `path("site.typ")`) and Mycel stores the entry as `/doc.typ` (`engine-host.ts:236`). Fix: alias the original entry name to the document. Unverified.
- **modern-ucas-thesis:** the label loss is a round-trip difference (A10).
- **Metric:** "file not found" diagnostics 7 → 0.

### A6. Fonts (alias map S, store additions M, CJK larger) — steps 1–2 done 2026-12-05 (banners 391 → 222); CJK open

- **Evidence:** 391 of 842 settled starters show the missing-fonts banner. About 145 compiling starters ask for a CJK family.
- **Alias map for proprietary families:**
  - Times New Roman (133) → TeX Gyre Termes.
  - Arial (97) and Helvetica (20) → TeX Gyre Heros or Liberation Sans.
  - Courier New (35) → Liberation Mono.
  - Consolas (21) and Menlo (25) → DejaVu Sans Mono.
  - Georgia (15) → Gelasio.
  - SimSun (70), Songti SC (35) → Noto Serif CJK SC.
  - SimHei (65), Heiti SC (26), STHeiti (23) → Noto Sans CJK SC.
  - KaiTi (40) → LXGW WenKai. Check the licences before shipping.
- **Free fonts to add:** Liberation Sans/Serif (43/19), Source Sans 3 plus a "Source Sans Pro" alias (25/29), Fira Sans (28), IBM Plex Mono (27), Noto Sans (27), Roboto (25), Font Awesome 7 Free and Brands (21/24), DejaVu Sans (24), New Computer Modern Sans (23), Fira Code (21), JetBrains Mono (21), STIX Two Math (20), Noto Serif/Sans CJK SC (45/29).
- **Where:** `scripts/font-store.ts`.
- **Unverified:** whether the banner fires when a later family in a fallback list resolved. If so, "still missing" overstates the harm.
- **Metric:** banner count 391 → under 150.

### A7. Comments in the importer (S, 494 templates) — done 2026-12-05

- **Problem:** a comment directly above a statement merges into one raw block (`import.rs:213-226`). `rawDisplay` then sees neither a pure comment nor a pure import (`packages/editor/src/raw-kind.ts:73-78`) and shows code.
- **Examples:** abntly (a 20-line banner plus `#import` as code), almost-tud-letter, fancy-uc3m-thesis.
- **Change:** do not merge a comment with a following statement; attach it as a note on the next block.
- **Metric:** `block <comment>` occurrences and raw share down.

### A8. Small importer conversions (S each)

- **Links:** `#link("url", [body])` and `#link("url")` → link mark (47 templates; `inline_call` at `import.rs:763` only takes the trailing-body form).
- **Footnotes:** `#footnote[..]` → footnote node (71).
- **Citations and labels:** `#cite(..)` (43) and inline `<label>` (36) → the existing reference chip or a label attribute.
- **Placeholder text:** `#lorem(n)` → placeholder text (block 196 templates / 952 calls, inline 86).
- **Breaks and spacing:** `#pagebreak()` (121 / 287) and `#v(..)` (62 / 158) → divider and spacer.
- **Calls kept raw:** bare identifiers such as `#pause` (13) and `#toc`, and calls with two content bodies such as `#toolbox.side-by-side[..][..]` and `#grid[..][..]`. `code_expr_block` only accepts 0 or 1 trailing body (`import.rs:564-575`); 99 templates, 284 blocks.
- **Term lists:** `/ term: desc` (33 templates, 118 blocks; `import.rs:342-346`).
- **Metric:** the matching `raw_heads` rows shrink.

### A9. Native blocks worth building

- **Figure (M/L):** the most used call, 236 templates and 624 uses. Image, table or code body with caption and label.
- **Table editor (L):** `table` 41 templates.
- **Grid and columns (M):** `grid` 43, `align` 68.
- **Chapter block for `#include` (S/M):** 98 templates, 221 blocks. It links to the file the Files panel already lists.
- **Not as native blocks:** theorem-like environments, slides and CV entries are better served by presentation (Part B).

### A10. Round-trip differences (M, 49 templates)

Re-run after A3, since the preamble changes what is serialized. Then bucket the remaining diffs by a text diff of the two sources. ilm 3.1.0 is one of them; its first difference is on page 11.

### A11. Leave as raw Typst on purpose

- **Control flow:** `#for`, `#if`, `#context`, `#{}` (47 templates, 87 blocks).
- **Function definitions:** `#let f(..) = ..`.
- **Selector show rules with closures.**
- **Programs:** YAML-driven CVs such as academicv, where the whole starter is code and the content is in `template.yml`.
- **Showcase starters:** aatts, for example.
- **Single-grid posters.**

Present these collapsed (B1) instead of converting them.

### Additions from the Typst 0.15.1 manual (2026-12-11)

Found by reading the manual (tutorial §2.4 and reference §3.6) against the importer, using two probe files run through `to_json` on core `main` df6773c. Each item says how the block is written back, since the round trip must stay identical and the `.typ` must stay portable.

#### A12. Templates defined in the same file (S/M) — done 2026-12-11

- **Problem:** the tutorial's own template (§2.4.2–2.4.4) is `#let conf(..) = {..}` followed by `#show: conf.with(..)`, with no import. The importer finds no header and makes one raw block of both. `resolve` (`crates/doc-model/src/import.rs:369`) only looks at imports.
- **Change:** also resolve the show rule's function against a `#let` the preamble defines. `Template.package` becomes optional, or `Template` gets a local marker.
- **Write-back:** the preamble verbatim (the `#let` included), and the show rule as today.

#### A13. Document metadata and `#title()` (M) — done 2026-12-11

- **Problem:** in 0.15 the title is metadata (`#set document(title: [..], author: ..)`, §3.6.6) and templates print it with `title()` (§3.6.22, tutorial §2.4.5). Today `#set document` is an opaque preamble string, and `#title()` is a bodyless function call shown as a crop.
- **Change:**
  - Parse `#set document(..)` into fields (title, author, keywords, date, description) in the Setup box (B1). Use the title for the page name (B14).
  - Add a native title block whose text is the document title, or its own body.
- **Write-back:** the `#set document(..)` statement in its preamble position, with unknown arguments kept verbatim. The block writes `#title()`, or `#title[..]` when it has a body of its own.
- **Status (2026-12-11):** the metadata half is done.
  - The importer lifts the header's first plain `#set document(..)` out of the preamble into `Template.document` (its arguments, its preamble index `at`, `multiline`). The serializer writes it back at that index.
  - The front matter shows its arguments as a "Document" group of fields, beside the template's own options.
  - A page with no template `title` takes the document's title as its name (`template_title` in `workspace.rs`). Unlike the template's title, the document's title may be a plain string.
  - The title block: `#title()` and a one-line `#title[..]` are a `title` node (inline content). An empty one writes `#title()`, and the desktop editor draws the document's title over it, dimmed, in the template's look for titles; typing into it gives it a body of its own. `#title[]`, a multi-line body or any argument stays a call.
  - Not done: a document that defines or imports its own `title` function still gets the block (its `.typ` is unaffected). The web app needs CSS for `is-document-title` to show the title it carries.

#### A14. `#divider()` for horizontal rules (S) — done 2026-12-11

- **Problem:** 0.15 has `divider` (§3.6.5), a thematic break that templates restyle with `#show divider: ..`. Mycel writes every rule as `#line(length: 100%)` (`crates/doc-model/src/serialize.rs:304`), so a template's divider style never applies. That covers the slash menu, `---`, Markdown and docx. The importer turns `#divider()` into a function call.
- **Change:** import both forms as `horizontalRule`. Mark the ones read as `#line` with `form: "line"`.
- **Write-back:** `form: "line"` writes `#line(length: 100%)`; any other rule writes `#divider()`.
- **Caveat:** the `.typ` then needs Typst 0.15 or later. Update the slash menu hint (`#line`) in both editors.

#### A15. Headings written as function calls (S) — done 2026-12-11

- **Problem:** templates use `#heading(numbering: none)[Abstract]` (and `outlined:`, `bookmarked:`, `level:`) for unnumbered front matter. It is imported as a function block with `inline: true`.
- **Change:** import it as a `heading` whose `args` attribute keeps the other named arguments. `level:` goes into `level` (default 1).
- **Write-back:** `= ..` when `args` is empty, and the function form when it isn't.

#### A16. Calls on call results are not function blocks (S, a bug) — done 2026-12-11

- **Problem:** `#counter(heading).update(0)` becomes a function block named `counter(heading).update`. The callee check in `code_expr_block` (`import.rs:817`) lets any field access through, including one on a call. This is the usual appendix line, next to `#set heading(numbering: "A.1")`.
- **Change:** accept only an identifier path (`ident_path`). Anything else becomes `rawTypst`, which B2 already keeps from cropping.

#### A17. Quotes under a set rule (S) — done 2026-12-11

- **Problem:** the manual's example (§3.6.17) is `#set quote(block: true)` followed by `#quote(attribution: [Plato])[..]`. Only the literal `#quote(block: true)[..]` becomes a blockquote today; this form is a function block.
- **Change:** any `#quote(..)[..]` alone on its line becomes a blockquote with `attribution` (inline content) and `block` attributes.
- **Write-back:** the arguments as read. A quote without `block: true` stays without it.

#### Design notes for A8 and A9 from the manual

- **Figure (A9):** Typst works out the kind from the body (§3.6.8), so store `kind` only when the file gives it.
  - **Two forms:** the body as a positional argument (`figure(image(..), caption: [..])`, the common one) and as a trailing body. Record which was read so it writes back the same way.
  - **Parts:** the caption is inline content. The body is an image, a table (reuse `import/table.rs`) or code. `placement`, `supplement` and `gap` are kept verbatim.
- **Grid (A9):** the usual form is `#grid(columns: .., [a], [b])`, and its cells come through as code strings today. Parse it with the table importer.
- **Footnote (A8):** a footnote attaches to the word before it, even across a space (§3.6.9). Make it an inline atom with an editable body. Keep the reuse form `#footnote(<fn>)` raw.
- **Still open, as the probe shows:** `#cite(<key>)` and `#link("url")` without a body (A8); `#pagebreak()`, `#v(..)` and `#lorem(..)` drawn as crops (B9); term lists, the only markup in the manual's syntax table (§3.1.2) without a node; and calls with two bodies (`#enum(..)[x][y]`, `#grid[..][..]`).
- **Desktop:** a bodyless call is a `functionCall` atom drawn as a crop, so a figure's caption can only be edited as source. `functionBlock` has no node view (`apps/desktop/src/editor/schema.ts:119`). Check how its name and arguments show (`#block(fill: ..)[..]`, `#columns(2)[..]`) before adding figure and quote nodes.

**Order:** A16, then A12, A14 and A15, then A13 and the figure node.

## Part B — How blocks are presented and how they function

### What the screenshots show

- **Unrecognised header.** The reader gets an import chip, raw `#set`/`#let` code, then the `#show:` block drawn as a crop of wherever its arguments print.
  - ilm: the title page appears in template styling.
  - abiding-ifacconf: the whole first page appears as an image above the same text as blocks.
  - aatts: five stacked running-header strips.
  - enseeiht-internship-report: five rows of header logos.
  - simple-inria-touying-theme: "Title / Subtitle / Authors" at about 110px.
- **Page-producing calls are empty dashed boxes.** `#cover-page` (ilm), `#cover`, `#decl-page`, `#outline-page` (modern-scut-thesis) and `#title-slide` (simple-inria, touying-pres-uge).
  - Likely cause: `foreign_block` only searches the page of the previous drawn block, within 24pt (`crates/typst-world/src/regions.rs:328-373`).
- **Crops take the page's full width.** In boxed-sheet, thin strips of other columns sit between paragraphs. In abiding-ifacconf, the equation crop includes the neighbouring column's text. The cause is `regions.rs:268-281`.
- **Scale follows the page.** simple-research-poster is about 4px text. basic-polylux shows the same block twice, once per subslide.
- **Code dominates for non-Typst users.**
  - academicv is 2,400px of `#let` and `#for`.
  - modern-scut-thesis opens with a 35-line `#let (..) = documentclass(..)`.
  - invoice-pro shows `#item([Concept & Wireframing], price: 1200.00, ..)` as a mono signature in a dashed box.
- **Comments are the heaviest element.** Full-width tinted bars, a 25-line italic note in invoice-pro, and commented-out code rendered as prose in academicv.
- **The good case exists.** academi-notes-gr has a template bar, five plain text fields, and headings in the template's colours.

### Proposals

| # | priority | proposal | size |
|---|---|---|---|
| B1 | 1 | **Document setup card.** One collapsed line at the top: "Template ilm 3.1.0 · 2 packages · 1 setting · 3 notes". Expanded, it has sections: Template (fields), Packages (chips), Settings (`#set` rows such as "Text language: en"), Definitions (`#let`, as code), Notes (comments). It replaces the chip and raw setup blocks, and is the editor side of A3. | M |
| B2 | 1 | **No crops for setup blocks.** Exclude raw blocks that are only `#show`/`#set`/`#let`/`#import` in `renderedBlocks` (`engine-host.ts:185-191`). This removes the stacked header strips and the duplicated first page. | S |
| B3 | 2 | **Page cards.** A call that fills whole pages shows as a labelled card ("Cover page · ilm") with page thumbnails, and click edits its arguments. Extend `foreign_block` to claim whole foreign pages between the previous and next block. Covers cover (29 templates), title-slide (68), outline-slide (36), outline-page (17), decl-page (13). | M |
| B4 | 2 | **Crop geometry.** Use the block's own column for width. Cap scale so template body text matches editor text. Show one crop per block for subslides. Keep full-width only when the page is single column. | M |
| B5 | 2 | **Typed fields instead of signatures.** Where every argument is a simple literal, show a labelled row: "Item · Concept & Wireframing · price 1200.00 · quantity 1". Types come from `package_functions`: string, toggle, number with unit, colour, tags, rich content. Anything else stays source-first, as decided on 2026-12-02. | M/L |
| B6 | 2 | **Front matter value shapes** (`apps/web/src/components/editor/FrontMatter.vue:41-56`, `packages/editor/src/front-matter.ts:43-50`). Dictionaries become sub-forms, string arrays become tags, `sys.inputs.at("k", default: v)` shows `v`, closures collapse under Advanced. Descend into touying's positional `config-info(title: ..)`, which 53 starters use and the form drops today. cyber-cv-letter has 7 of 9 fields as code. | M |
| B7 | 2 | **Quieter comments.** A thin margin note style, consecutive notes grouped, long notes collapsed to two lines, and a "Template hints" toggle to hide all. Detect commented-out code and show it as disabled code. | S |
| B8 | 3 | **Inline raw as fixed-size chips.** In quati-curriculum, `#heading_icon("tabler:books")` renders at H1 size. Render inline math from a tight crop instead of `$beta$` source (150 templates, 1,372 uses). | S chips, M math |
| B9 | 3 | **Placeholder, spacer, page break.** `#lorem` becomes editable-looking placeholder text with "Replace". In almost-tud-letter the paragraphs are serif images beside an editable sans salutation. `#v(1cm)` becomes a thin spacer, not a labelled box. | S |
| B10 | 3 | **Environments as callouts.** theorem (35), proof (37), definition (30), lemma, corollary, example and question get a human title and a solid left rule instead of a dashed box with `#theorem`. | S |
| B11 | 3 | **Slides.** Each `#slide[..]`, or each heading that starts a touying slide, becomes a numbered card with a small 16:9 thumbnail. `#pause` becomes a small divider chip. | M |
| B12 | 3 | **Heading legibility** (`packages/editor/src/heading-look.ts`). Keep a minimum size and weight step. In abiding-ifacconf, "Introduction" reads as body text. In jastylest, headings are missing-glyph boxes. | S |
| B13 | 3 | **Status honesty.** vienna-tech shows "Compiled in 5 ms" beside an error and "Rendering…". Show "1 error". Font warnings appear both in the banner and under the `#set text` block (ilm, boxed-sheet); keep the inline one. | S |
| B14 | 4 | **Page name** (`apps/web/src/utils/headingTitle.ts:39`). Use the template's `title` argument, then the package name. Today medieval-resume is named after a list-item sentence, fancy-uc3m-thesis is ".", abntly is "Introdução". | S |
| B15 | 4 | **Template label.** Show the package name. "Project", "Cv" and "Ifacconf rules" are title-cased function names. | S |
| B16 | 4 | **Files panel.** Files reached by `#import` are listed as "Not included" (fancy-uc3m-thesis `config/glossary.typ`, modern-scut-thesis `info.typ`), because `includeOrder` follows only `#include` (`apps/web/src/utils/includes.ts:58-74`). In split view at 1400px the editor gets about 330px; collapse the panel there. | S |
| B17 | 4 | **Import chip.** Trailing comments leak into the text (modern-scut-thesis shows `* // …`, from the regex at `raw-kind.ts:60`). Multi-line imports fall back to code (quati-curriculum). Both go away with B1. | S |

Unverified presentation notes:
- **Raw block styling:** some raw blocks have a grey fill and others only a left bar (simple-research-poster, fancy-uc3m-thesis). The reason wasn't found.
- **CJK tofu:** in the modern-scut-thesis editor text and sidebar it may be the sweep machine's fonts. In jastylest the rendered crop itself has missing kanji.

### Sweep additions that make these measurable

- **Function blocks with no crop** (B3).
- **Whether the default wrapper was applied** (A2).
- **Setup blocks versus content blocks** (B1).
- **Round trip through the preview wrapper** (A2).

`previewPages` counts `.page svg` nodes in the DOM (abntly 2 versus 17 pages in Rust). Don't use it as a metric until it's clear whether the preview is virtualised.

## First 5 things to do

1. **Pass cap (A1):** progress-based loop and an honest "couldn't load" state. 28 templates.
2. **Default-template wrapper (A2):** stop wrapping documents that have their own `#show:`, and fix `mycel-plain`. Up to 522 starters previewed as the template intends.
3. **Ordered preamble (A3) with the setup card (B1) and no setup crops (B2).** Header 40% → about 75%, mostly raw 321 → about 104.
4. **Starter files (A5):** keep files the entrypoint references and alias the entry name. 7 diagnostics.
5. **Page cards and column-aware crops (B3, B4).** Fixes the empty dashed boxes and the stray strips.
