// Typst's styling calls as marks, as `core/packages/editor/src/style-marks.ts`:
// `#text(purple)[..]` is purple text in the editor and stays editable, and so
// are `#highlight`, `#smallcaps`, `#sub` and `#super`. Here: the colours they
// show in, the look of each mark in the editor, and which typed call stands
// for which mark (`typing.ts` applies them).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichNodeJSON } from "nsh/base"

/** Typst's named colours (`std.color`) as hex. A document's colours are data, not theme roles. */
const NAMED: Record<string, string> = {
  black: "#000000",
  gray: "#aaaaaa",
  silver: "#dddddd",
  white: "#ffffff",
  navy: "#001f3f",
  blue: "#0074d9",
  aqua: "#7fdbff",
  teal: "#39cccc",
  eastern: "#239dad",
  purple: "#b10dc9",
  fuchsia: "#f012be",
  maroon: "#85144b",
  red: "#ff4136",
  orange: "#ff851b",
  yellow: "#ffdc00",
  olive: "#3d9970",
  green: "#2ecc40",
  lime: "#01ff70",
}

/** Typst's default highlight fill (`#fffd11a1`). */
export const DEFAULT_HIGHLIGHT = "#fffd11a1"

/** A Typst number or percentage (`128`, `50%`) as 0–255. */
function channel(value: string): number | undefined {
  const text = value.trim()
  const percent = /^(-?[\d.]+)%$/.exec(text)
  if (percent) return (Number(percent[1]) / 100) * 255
  const number = Number(text)
  return text !== "" && Number.isFinite(number) ? number : undefined
}

const hex2 = (value: number) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0")

/**
 * A Typst colour expression as `#rrggbb` (or `#rrggbbaa`): named colours,
 * `rgb("#hex")`, `rgb(r, g, b)`, `luma(..)`; a method on one
 * (`purple.lighten(20%)`) shows its base colour. `undefined` for anything else
 * (shown in the text colour). Main's `typstColorCss`, in hex.
 */
export function typstColorHex(code: string): string | undefined {
  const text = code.trim()
  const named = /^([a-z]+)(?:\.[\w-]+\(.*\))*$/.exec(text)
  if (named) return NAMED[named[1] ?? ""]
  const hex = /^rgb\(\s*"#?([0-9a-fA-F]{3,8})"\s*\)$/.exec(text)?.[1]
  if (hex) {
    const full = hex.length === 3 || hex.length === 4 ? [...hex].map((c) => c + c).join("") : hex
    return full.length === 6 || full.length === 8 ? `#${full.toLowerCase()}` : undefined
  }
  const rgb = /^rgb\(([^()]*)\)$/.exec(text)?.[1]
  if (rgb) {
    const parts = rgb.split(",").map(channel)
    if (parts.length >= 3 && parts.length <= 4 && parts.every((part) => part !== undefined)) {
      return `#${(parts as number[]).map(hex2).join("")}`
    }
  }
  const luma = /^luma\(([^(),]*)\)$/.exec(text)?.[1]
  const value = luma === undefined ? undefined : channel(luma)
  return value === undefined ? undefined : `#${hex2(value).repeat(3)}`
}

/** Whether Typst code is a colour, as the importer decides (`is_color` in `crates/doc-model`). */
export function isTypstColor(code: string): boolean {
  const text = code.trim()
  if (/^[a-z]+$/.test(text)) return text in NAMED
  if (/^(?:rgb|luma|cmyk|oklab|oklch|color\.[\w-]+)\(.*\)$/s.test(text)) return true
  return /^[a-z]+\.[\w-]+\(.*\)$/s.test(text) && (text.split(".")[0] ?? "") in NAMED
}

/** A mark a styling call stands for. */
export interface StyleMark {
  type: string
  attrs?: Record<string, string>
}

/** The mark a styling call stands for (`text`, `(purple)` → colour), or `undefined`. `args` keeps its parentheses. */
export function styleMarkOf(name: string, args: string | undefined): StyleMark | undefined {
  const inner = args?.slice(1, -1).trim() ?? ""
  const plain = (type: string) => (inner === "" ? { type } : undefined)
  switch (name) {
    case "strong":
      return plain("bold")
    case "emph":
      return plain("italic")
    case "underline":
    case "strike":
    case "smallcaps":
    case "sub":
    case "super":
      return plain(name)
    case "highlight": {
      if (inner === "") return { type: "highlight" }
      const fill = /^fill\s*:\s*(.+)$/s.exec(inner)?.[1]?.trim()
      return fill && isTypstColor(fill) ? { type: "highlight", attrs: { fill } } : undefined
    }
    case "text": {
      const color = inner.replace(/^fill\s*:\s*/, "").trim()
      return color && !color.includes(",") && isTypstColor(color) ? { type: "color", attrs: { color } } : undefined
    }
    default:
      return undefined
  }
}

type MarkStyle = Record<string, unknown>

/** How the call marks look whatever their attributes. */
const BASE_STYLES: Record<string, MarkStyle> = {
  smallcaps: { fontVariant: ["small-caps"] },
  sub: { fontSize: "75%", verticalAlign: "text-bottom" },
  super: { fontSize: "75%", verticalAlign: "text-top" },
  highlight: { backgroundColor: DEFAULT_HIGHLIGHT },
}

/** The `color` and `highlight` attribute values in `node`. */
function collectStyleAttrs(node: RichNodeJSON, colors: Set<string>, fills: Set<string>): void {
  for (const mark of node.marks ?? []) {
    const attrs = (mark.attrs ?? {}) as { color?: unknown; fill?: unknown }
    if (mark.type === "color" && typeof attrs.color === "string") colors.add(attrs.color)
    if (mark.type === "highlight" && typeof attrs.fill === "string") fills.add(attrs.fill)
  }
  for (const child of node.content ?? []) collectStyleAttrs(child, colors, fills)
}

/**
 * The editor's `styles.marks` for `doc`: each colour and fill the document
 * uses as its own entry (`color[color=purple]`), since a mark's look in the
 * editor is found by its attributes, plus the marks' fixed looks.
 */
export function markStyles(doc: RichNodeJSON): Record<string, MarkStyle> {
  const colors = new Set<string>()
  const fills = new Set<string>()
  collectStyleAttrs(doc, colors, fills)
  const styles: Record<string, MarkStyle> = { ...BASE_STYLES }
  for (const color of colors) {
    const hex = typstColorHex(color)
    if (hex) styles[`color[color=${color}]`] = { color: hex }
  }
  for (const fill of fills) {
    const hex = typstColorHex(fill)
    if (hex) styles[`highlight[fill=${fill}]`] = { backgroundColor: hex }
  }
  return styles
}

/** A call's name: an identifier, optionally with field access (`emoji.face`). */
const NAME = String.raw`[a-zA-Z][\w-]*(?:\.[a-zA-Z][\w-]*)*`
/** Arguments in parentheses, one level of nesting (`(fill: rgb("#f00"))`). */
const ARGS = String.raw`\((?:[^()]|\([^()]*\))*\)`
/** A call with a body, completed by typing its closing `]` (not after a backslash). Groups: name, arguments, body. */
export const INLINE_CALL_TYPED = new RegExp(String.raw`(?<!\\)#(${NAME})(${ARGS})?\[([^\[\]]*)\]$`)
/**
 * A call without a body, completed by a space (not Enter: a call alone on a
 * line becomes a block): needs arguments or a field access, so `#tag ` stays
 * text. Group: the call without `#`.
 */
export const INLINE_CALL_SPACE_TYPED = new RegExp(String.raw`(?<!\\)#((?:${NAME}${ARGS})|(?:[a-zA-Z][\w-]*(?:\.[a-zA-Z][\w-]*)+)) $`)
