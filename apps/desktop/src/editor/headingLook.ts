// Headings that look like the template's (main's `heading-look.ts`): after
// each compile the engine says how Typst set every heading (its printed text,
// number included, and its font, size, weight, style and colour), and the
// editor shows the same, so a thesis template's "2.1 Background" in its
// heading font appears as such while writing.
//
// NSH gives a node decoration's classes to the block but not to its text, and
// a widget decoration is an empty view. So the look is the RichEditor's
// typed style per heading level (`styles.nodes["heading[level=2]"]`, from the
// first heading of that level: templates style headings by level), and the
// number is a spacer widget before the heading's text with the number drawn
// over it in the editor's content layer (`headingNumbers.ts`). Sizes are
// relative to the body text, so they follow the editor's text size and zoom.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { TextStyle as ViewTextStyle } from "nsh"
import type { RichDecoration, RichNodeJSON } from "nsh/base"
import type { TextStyle } from "../native/engine"
import { rangeAt } from "./blocks"

/** How the template set a heading. */
export interface HeadingLook {
  /** The heading's child indexes from the document. */
  path: readonly number[]
  /** The heading as printed, number included (`2.1 Background`). */
  text: string
  /**
   * The heading's own text in the compiled document: the number is `text`
   * minus this, so it stays while the user types ahead of the compile.
   */
  own: string
  style: TextStyle | null
}

/** The heading looks and the body size (points) they are relative to. */
export interface HeadingLooks {
  headings: readonly HeadingLook[]
  bodySize: number | null
}

export const NO_HEADING_LOOKS: HeadingLooks = { headings: [], bodySize: null }

/** The decorations' plugin (`schema.ts: DECORATION_KEYS`). */
export const HEADING_LOOK_KEY = "mycelHeadingLook"

/** The editor's body text size in points at zoom 1 (`text-base`). */
export const BODY_PX = 16

/** The room between a heading's number and its text, in ems of the heading (main's `margin-inline-end: 0.5em`). */
export const NUMBER_GAP_EM = 0.5

/** The part of `printed` before the heading's own text, e.g. `2.1` or `Chapter 3:`. */
export function headingNumber(printed: string, text: string): string {
  const shown = printed.trim()
  const own = text.trim().replace(/\s+/g, " ")
  if (!own || !shown.endsWith(own)) return ""
  return shown.slice(0, shown.length - own.length).trim()
}

/** A colour worth showing in both themes: not a near-black or near-white grey. */
export function isTintedColor(hex: string | null): boolean {
  const match = hex ? /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex) : null
  if (!match) return false
  const [r, g, b] = match.slice(1, 4).map((h) => parseInt(h, 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const saturation = max === 0 ? 0 : (max - min) / max
  return saturation > 0.25 && max > 0.2
}

/** A heading's size in points: its share of the body size, at `zoom`; `null` without a body size. */
export function headingSize(style: TextStyle, bodySize: number | null, zoom: number): number | null {
  if (!bodySize || bodySize <= 0 || style.size <= 0) return null
  return Math.round((style.size / bodySize) * BODY_PX * zoom * 10) / 10
}

/** The text style of a heading set like `style`, relative to `bodySize`, at editor zoom `zoom`. */
export function headingTextStyle(style: TextStyle, bodySize: number | null, zoom: number): ViewTextStyle {
  const out: ViewTextStyle = {
    fontWeight: Math.round(style.weight / 100) * 100,
    fontStyle: style.italic ? "italic" : "normal",
  }
  if (style.family.trim()) out.fontFamily = style.family
  const size = headingSize(style, bodySize, zoom)
  if (size !== null) {
    out.fontSize = size
    out.lineHeight = Math.round(size * 1.25 * 10) / 10
  }
  if (style.color && isTintedColor(style.color)) out.color = style.color.slice(0, 7).toLowerCase()
  return out
}

/** A heading look placed in the current document: where its heading is and the number it shows. */
export interface PlacedHeading {
  from: number
  to: number
  /** Its level (1 to 6), 0 for the document's title (a `title` block). */
  level: number
  /** Its number (`2.1`), empty for none. */
  number: string
  /** Its look, `null` with none. */
  style: ViewTextStyle | null
}

/** The looks of `looks` on the headings and titles of `doc` (stale paths and other blocks skipped), at editor zoom `zoom`. A title has no number. */
export function placeHeadings(doc: RichNodeJSON, looks: HeadingLooks, zoom: number): PlacedHeading[] {
  return looks.headings.flatMap((look) => {
    const at = rangeAt(doc, look.path)
    const title = at?.node.type === "title"
    if (!at || (at.node.type !== "heading" && !title)) return []
    return [
      {
        from: at.from,
        to: at.to,
        level: title ? 0 : Number(at.node.attrs?.level ?? 1),
        number: title ? "" : headingNumber(look.text, look.own),
        style: look.style ? headingTextStyle(look.style, looks.bodySize, zoom) : null,
      },
    ]
  })
}

/** The editor's node styles for `placed`: per level, the look of its first heading; `title`, the first title's. */
export function headingNodeStyles(placed: readonly PlacedHeading[]): Record<string, ViewTextStyle> {
  const styles: Record<string, ViewTextStyle> = {}
  for (const heading of placed) {
    const key = heading.level === 0 ? "title" : `heading[level=${heading.level}]`
    if (heading.style && !styles[key]) styles[key] = heading.style
  }
  return styles
}

/**
 * The spacers before the numbers of `placed`, each as wide as `widths` says
 * its number was drawn (none until it was) and the gap after it.
 */
export function numberSpacers(placed: readonly PlacedHeading[], widths: ReadonlyMap<number, number>, zoom: number): RichDecoration[] {
  return placed.flatMap((heading) => {
    const width = widths.get(heading.from)
    if (!heading.number || width === undefined) return []
    const own = heading.style?.fontSize
    const size = typeof own === "number" ? own : BODY_PX * zoom
    const room = Math.ceil(width + NUMBER_GAP_EM * size)
    return [{ from: heading.from + 1, kind: "widget" as const, widget: "heading-number", side: -1, spec: { class: `w-[${room}px] h-px` } }]
  })
}
