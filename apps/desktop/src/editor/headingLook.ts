// Heading numbers as the template prints them (main's `heading-look.ts`):
// after each compile the engine says how Typst printed every heading (its
// text, number included), and the editor shows the same number before it, so
// a thesis template's "2.1 Background" appears as such while writing. The
// editor keeps its own font, size and colour for headings.
//
// A widget decoration is an empty view in NSH, so the number is a spacer
// widget before the heading's text with the number drawn over it in the
// editor's content layer (`headingNumbers.ts`).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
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

/** The room between a heading's number and its text, in ems of the body text (main's `margin-inline-end: 0.5em`). */
export const NUMBER_GAP_EM = 0.5

/** The part of `printed` before the heading's own text, e.g. `2.1` or `Chapter 3:`. */
export function headingNumber(printed: string, text: string): string {
  const shown = printed.trim()
  const own = text.trim().replace(/\s+/g, " ")
  if (!own || !shown.endsWith(own)) return ""
  return shown.slice(0, shown.length - own.length).trim()
}

/** A heading look placed in the current document: where its heading is and the number it shows. */
export interface PlacedHeading {
  from: number
  to: number
  /** Its level (1 to 6), 0 for the document's title (a `title` block). */
  level: number
  /** Its number (`2.1`), empty for none. */
  number: string
}

/** The looks of `looks` on the headings and titles of `doc` (stale paths and other blocks skipped). A title has no number. */
export function placeHeadings(doc: RichNodeJSON, looks: HeadingLooks): PlacedHeading[] {
  return looks.headings.flatMap((look) => {
    const at = rangeAt(doc, look.path)
    const title = at?.node.type === "title"
    if (!at || (at.node.type !== "heading" && !title)) return []
    return [{ from: at.from, to: at.to, level: title ? 0 : Number(at.node.attrs?.level ?? 1), number: title ? "" : headingNumber(look.text, look.own) }]
  })
}

/**
 * The spacers before the numbers of `placed`, each as wide as `widths` says
 * its number was drawn (none until it was) and the gap after it.
 */
export function numberSpacers(placed: readonly PlacedHeading[], widths: ReadonlyMap<number, number>, zoom: number): RichDecoration[] {
  return placed.flatMap((heading) => {
    const width = widths.get(heading.from)
    if (!heading.number || width === undefined) return []
    const room = Math.ceil(width + NUMBER_GAP_EM * BODY_PX * zoom)
    return [{ from: heading.from + 1, kind: "widget" as const, widget: "heading-number", side: -1, spec: { class: `w-[${room}px] h-px` } }]
  })
}
