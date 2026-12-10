// Typst highlighting from the engine's own parser (`engine.highlight`, Typst's
// `typst_syntax::highlight`), shown as the code editor's decorations, so the
// colours match the block editor's source fields exactly and no Typst grammar
// has to be kept in step with Typst (docs/options/source-editor.md). The
// colours are the web app's (`apps/web/src/style.css`, `.cm-typst .typ-…`),
// as theme tokens.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { EditorDecoration } from "nsh/base"
import type { HighlightSpan } from "../native/engine"
import { PositionMap } from "./text"

/**
 * The classes of each highlighter tag (`Tag::css_class()` without `typ-`).
 * The long names are the facade's examples (`keyword`, `string`, …), in case
 * Rust sends those.
 */
const TAG_CLASSES: Readonly<Record<string, string>> = {
  comment: "text-syntax-comment italic",
  punct: "text-syntax-punct",
  "math-delim": "text-syntax-punct",
  "math-delimiter": "text-syntax-punct",
  "math-group": "text-syntax-punct",
  escape: "text-syntax-op",
  marker: "text-syntax-op",
  term: "text-syntax-op",
  "math-op": "text-syntax-op",
  "math-operator": "text-syntax-op",
  op: "text-syntax-op",
  operator: "text-syntax-op",
  strong: "font-bold",
  emph: "italic",
  link: "text-syntax-ref",
  label: "text-syntax-ref",
  ref: "text-syntax-ref",
  raw: "text-syntax-str",
  heading: "font-bold text-syntax-func",
  key: "text-syntax-key",
  keyword: "text-syntax-key",
  num: "text-syntax-num",
  number: "text-syntax-num",
  str: "text-syntax-str",
  string: "text-syntax-str",
  func: "text-syntax-func",
  function: "text-syntax-func",
  pol: "text-syntax-var",
  interpolated: "text-syntax-var",
  // Errors get the compiler's own underline (diagnostics); the parser's mark stays quiet.
  error: "",
}

/** The classes tag `tag` is drawn with; `undefined` for a tag that has none. */
export function tagClass(tag: string): string | undefined {
  const name = tag.startsWith("typ-") ? tag.slice(4) : tag
  return TAG_CLASSES[name] || undefined
}

/**
 * `spans` of `text` as the code editor's decorations: each span with a
 * colour, from its UTF-16 offsets to lines and columns. Spans past the text
 * (it changed since they were asked for) are left out.
 */
export function highlightDecorations(text: string, spans: readonly HighlightSpan[]): EditorDecoration[] {
  const map = new PositionMap(text)
  const decorations: EditorDecoration[] = []
  for (const span of spans) {
    const classes = tagClass(span.tag)
    if (!classes || span.start >= span.end || span.end > text.length) continue
    decorations.push({ range: map.range(span.start, span.end), class: classes })
  }
  return decorations
}
