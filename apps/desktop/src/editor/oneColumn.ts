// Rendered blocks laid out again at the editor's width, as main's
// `engine-host.ts: oneColumnLayout`: when a block sits in one column of a
// multi-column page, or the template's text is wider than the editor's
// column, the whole document is compiled once more with a set rule after
// its template header (one column, and a page as much narrower with the same
// side margins), so the block shows as wide as the editor with text the size
// of the editor's. The pure parts are here; `looks.ts` runs them.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { BlockSpan, PageRect, PageSize, TextArea } from "../native/engine"

/** Points of text the editor shows per pixel at 100%: main's `RENDER_PT` (10pt text is 16px). */
export const RENDER_PT = 1.6
/** The editor's width goes to the engine in steps of this many points, so a drag doesn't lay out on every pixel. */
export const COLUMN_STEP_PT = 10
/** Wait this long after the last resize before laying out again (main's `useEditorWidth`). */
export const COLUMN_SETTLE_MS = 200
/** The page's file in the preview's main file, and the copy the layout compiles in its place. */
export const DOC_PATH = "/doc.typ"
export const LAYOUT_PATH = "/layout.typ"
/** Put after the template header for the one-column layout when the text already fits. */
export const ONE_COLUMN = "\n#set page(columns: 1)\n"

/**
 * The editor's column in points at its scale: `inner` pixels of room for the
 * text at editor zoom `zoom`, rounded down to `COLUMN_STEP_PT`; 0 when there
 * is no room (a hidden editor).
 */
export function columnPoints(inner: number, zoom: number): number {
  if (!(inner > 0) || !(zoom > 0)) return 0
  return Math.max(0, Math.floor(inner / (RENDER_PT * zoom) / COLUMN_STEP_PT) * COLUMN_STEP_PT)
}

/** The set rule for the layout, and the page width it sets (`null`: the page keeps its width). */
export interface LayoutRule {
  rule: string
  pageWidth: number | null
}

/**
 * The set rule for an editor `column` points wide (0: not known yet) on
 * pages whose text sits in `area`: one column, and when the text is wider
 * than the column, a page as much narrower with the same side margins.
 */
export function layoutRule(area: TextArea | undefined, column: number): LayoutRule {
  if (!area || !column) return { rule: ONE_COLUMN, pageWidth: null }
  const text = area.pageWidth - area.left - area.right
  if (text <= column + 1) return { rule: ONE_COLUMN, pageWidth: null }
  const pt = (value: number) => `${value.toFixed(2)}pt`
  const width = area.left + column + area.right
  return {
    rule: `\n#set page(columns: 1, width: ${pt(width)}, margin: (left: ${pt(area.left)}, right: ${pt(area.right)}))\n`,
    pageWidth: width,
  }
}

/**
 * The indices of the blocks (by their `rects`, as `editorRegions` gives
 * them) to lay out again: those in one column of a multi-column page, and
 * when `resized`, every block drawn on a page of its own text. A block that
 * fills a whole page (a cover) keeps its crop.
 */
export function blocksToLayOut(rects: readonly (readonly PageRect[])[], resized: boolean): number[] {
  return rects.flatMap((list, i) => {
    const own = list.filter((rect) => !rect.whole)
    return own.some((rect) => rect.column) || (resized && own.length) ? [i] : []
  })
}

/**
 * `source` with `rule` after its template header (what comes before the
 * first block of `spans`), and how many bytes later each block now starts.
 * Spans are UTF-8 byte offsets, as Rust gives them.
 */
export function withRule(source: string, spans: readonly BlockSpan[], rule: string): { text: string; shift: number } {
  const bytes = new TextEncoder().encode(source)
  const at = spans.reduce((min, span) => Math.min(min, span.start), bytes.length)
  const insert = new TextEncoder().encode(rule)
  const joined = new Uint8Array(bytes.length + insert.length)
  joined.set(bytes.subarray(0, at))
  joined.set(insert, at)
  joined.set(bytes.subarray(at), at + insert.length)
  return { text: new TextDecoder().decode(joined), shift: insert.length }
}

/** The preview's main file with the page swapped for the layout's copy; `null` when it doesn't include the page. */
export function layoutMain(main: string): string | null {
  const include = `#include "${DOC_PATH}"`
  return main.includes(include) ? main.replace(include, `#include "${LAYOUT_PATH}"`) : null
}

/**
 * The size of the layout's pages: the widest of the preview's (the one
 * `area` was measured on) with the rule's width. A set rule that only
 * changes the columns or the width keeps the height.
 */
export function layoutPageSize(pageSizes: readonly PageSize[], rule: LayoutRule): PageSize | null {
  const widest = pageSizes.reduce<PageSize | null>((best, size) => (!best || size.width > best.width ? size : best), null)
  if (!widest) return null
  return { width: rule.pageWidth ?? widest.width, height: widest.height }
}

/**
 * The pixel size of a PNG `data:` URI, from its header; `null` for anything
 * else. A laid-out page's height in points follows from it (a template's
 * `height: auto` page is as tall as its text, not as the preview's pages).
 */
export function pngSize(uri: string): { width: number; height: number } | null {
  const comma = uri.indexOf(",")
  if (!uri.startsWith("data:image/png;base64,") || comma < 0) return null
  // The signature (8 bytes), the IHDR chunk's length and type (8), then width and height (4 each): 24 bytes, 32 base64 characters.
  const head = new Uint8Array(Buffer.from(uri.slice(comma + 1, comma + 33), "base64"))
  if (head.length < 24 || String.fromCharCode(...head.subarray(12, 16)) !== "IHDR") return null
  const word = (at: number) => ((head[at]! << 24) | (head[at + 1]! << 16) | (head[at + 2]! << 8) | head[at + 3]!) >>> 0
  const width = word(16)
  const height = word(20)
  return width > 0 && height > 0 ? { width, height } : null
}
