# Option: the code editor for Typst source

- **Status:** **adopted** CodeMirror 6 for the whole-page source mode (2026-12-07, branch `feat/source-editor`)
- **Decision:** CodeMirror 6 (`@codemirror/state`, `view`, `commands`, `search`, `lint`, `language`),
  with highlighting from the engine instead of a CodeMirror grammar. The block editor's raw Typst and
  math fields (`packages/editor/src/source-view.ts`, a textarea over a highlighted copy) are to move to
  the same editor next.

## Why CodeMirror 6
- **Modular:** only the pieces used are bundled; no web worker or global CSS.
- **Mobile:** it edits through `contenteditable`, so Android's keyboard, selection handles and IME
  are the platform's own, as in other fields (not yet checked on the phone).
- **CSP:** its styles are injected at runtime (constructable stylesheets where available, `<style>`
  otherwise). Every CSP Mycel ships allows `style-src 'unsafe-inline'`; `e2e/csp.ts` opens the source
  editor under the desktop policy and passes.
- **Extension points:** decorations, lint, search, autocomplete and hover tooltips, all needed later.

## Not chosen
- **Scaling up the textarea and overlay:** no line numbers, error underlines, search or bracket
  matching, and the overlay redraws the whole text on every key, which won't hold on a long page.
- **Monaco:** a few MB, its own workers and global styles, and poor on mobile.

## Highlighting
- From the engine's own parser: `highlightTypst` (`typst_syntax::highlight_html`) writes the whole
  source as escaped text in `typ-…` spans. `apps/web/src/source/highlight.ts` turns that into ranges,
  shown as mark decorations, so the colours match the block editor's source fields exactly and no
  Typst grammar has to be kept in step with Typst.
- It is asynchronous (the engine runs in a worker or natively): ranges arrive 60 ms after typing
  stops and are mapped through edits until then.
- A grammar (Lezer, or the WASM `codemirror-lang-typst`) would highlight synchronously but would be a
  second parser to keep up with Typst; not needed so far.

## The block editor's fields (part 2)
- The math and raw Typst fields use the same CodeMirror pieces (highlighting, colours), one small
  editor per open field. `packages/editor` stays free of CodeMirror: the host passes a field factory
  through `SourceFieldHost`, and without one the field is a plain textarea.
- This replaced the earlier highlighting, a transparent textarea over a highlighted copy, which had
  to keep two boxes' fonts, padding and scrolling in step.
- CodeMirror's injected styles are not in a cascade layer, and its base theme sets
  `display: flex !important` on the editor, so the fields' layout (inline fields as `inline-flex`)
  is set in a CodeMirror theme, not in the app's layered CSS.
