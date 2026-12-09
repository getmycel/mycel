// What the last compile says about the editor's blocks, as main's
// `block-render.ts`, `raw-kind.ts` and `diagnostics.ts` give Tiptap: the
// crops of the page each math, raw Typst or bodyless call block drew, and
// the compile's problems on the blocks they point at.
//
// One pass after each compile that made a document (`computeLooks`): the
// blocks are serialized, and only when that is the source the preview
// compiled do their spans mean anything on its pages. The result goes in the
// editor's context (`editorContext.ts`), where the atoms' node views read it
// by their position: NSH's node views get no decorations, so main's route for
// crops doesn't exist here. A problem on any other block is a node
// decoration (`problemDecorations`).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichDecoration, RichNodeJSON } from "nsh/base"
import * as engine from "../native/engine"
import type { BlockSpan, EditorRegions, PageSize, Ranges, RangeText, Serialized } from "../native/engine"
import { degrade } from "../preview/port"
import { rangeAt } from "./blocks"
import { NO_HEADING_LOOKS, type HeadingLooks } from "./headingLook"

/** A rectangle of a page image, in points, and the page it is cut from. */
export interface BlockCrop {
  /** The page drawn as a PNG `data:` URI. */
  image: string
  /** The page's size in points. */
  page: PageSize
  x: number
  y: number
  width: number
  height: number
}

/** A problem the compile found in a block. */
export interface BlockProblem {
  severity: "error" | "warning"
  message: string
}

/** What the compile made of one rendered block. */
export interface BlockLook {
  /** The atom's source as the compile saw it: the look belongs to the node only while it still holds it. */
  source: string
  /** Its crops, one per page it reaches; empty when it drew nothing. */
  crops: BlockCrop[]
}

/** One editor's looks, by where each block started in the document they were made for. */
export interface Looks {
  /** Rendered blocks, by position. */
  blocks: Map<number, BlockLook>
  /** Each block's problems, by its position, with where it ends. */
  problems: Map<number, { to: number; list: BlockProblem[] }>
  /** How the template set the headings (`headingLook.ts`). */
  headings: HeadingLooks
}

/** No looks yet. */
export const NO_LOOKS: Looks = { blocks: new Map(), problems: new Map(), headings: NO_HEADING_LOOKS }

const pathKey = (path: readonly number[]): string => path.join(".")

/** Blocks shown as the page draws them. */
const RENDERED = new Set(["mathBlock", "rawTypst", "functionCall"])

/** The source a rendered block holds (what its look is checked against). */
export function atomSource(node: { type: string; attrs?: Record<string, unknown> | null }): string {
  const attrs = node.attrs ?? {}
  if (node.type === "mathBlock") return String(attrs.src ?? "")
  if (node.type === "rawTypst") return String(attrs.source ?? "")
  return JSON.stringify([attrs.name ?? "", attrs.args ?? []])
}

/** The rendered blocks of `doc` with their paths. */
export function renderedBlocks(doc: RichNodeJSON): { path: number[]; node: RichNodeJSON }[] {
  const found: { path: number[]; node: RichNodeJSON }[] = []
  const walk = (node: RichNodeJSON, path: number[]) => {
    ;(node.content ?? []).forEach((child, index) => {
      const at = [...path, index]
      if (RENDERED.has(child.type)) found.push({ path: at, node: child })
      else walk(child, at)
    })
  }
  walk(doc, [])
  return found
}

/** What `computeLooks` asks of the engine; `null` where Rust can't say yet. */
export interface LooksPort {
  serialize(blocks: string): Promise<Serialized | null>
  editorRegions(ranges: Ranges): Promise<EditorRegions | null>
  /** The text each range printed and its style (headings, the body text). */
  texts(ranges: Ranges): Promise<RangeText[] | null>
}

/** Points of padding around a crop, as main's `REGION_PAD`. */
export const CROP_PAD = 2

/** Pixels per point the pages are drawn at for crops: main's `RENDER_PT` (1.6), twice for dense screens. */
export const CROP_PIXELS_PER_PT = 3.2

/** The engine's own calls for engine `id`'s document, its pages drawn `width` pixels wide. */
export function engineLooksPort(id: number, width: number): LooksPort {
  return {
    serialize: (blocks) => degrade(() => engine.serialize(blocks), null),
    editorRegions: (ranges) => degrade(() => engine.editorRegions(id, "/doc.typ", ranges, CROP_PAD, width), null),
    texts: (ranges) => degrade(() => engine.texts(id, "/doc.typ", ranges), null),
  }
}

/** A node's text, as the compile saw it. */
function textOf(node: RichNodeJSON | undefined): string {
  if (!node) return ""
  return node.text ?? (node.content ?? []).map(textOf).join("")
}

/**
 * How the headings of `doc` printed (main's `engine-host.ts: textRequests`):
 * each heading's span, and the first paragraph's for the body size.
 */
async function headingLooksOf(port: LooksPort, doc: RichNodeJSON, spans: readonly BlockSpan[]): Promise<HeadingLooks> {
  const headings: { span: BlockSpan; node: RichNodeJSON }[] = []
  let body: BlockSpan | undefined
  for (const span of spans) {
    const node = rangeAt(doc, span.path)?.node
    if (node?.type === "heading") headings.push({ span, node })
    if (node?.type === "paragraph" && !body) body = span
  }
  if (!headings.length) return NO_HEADING_LOOKS
  const ranges = [...headings.map(({ span }) => [span.start, span.end] as const), ...(body ? [[body.start, body.end] as const] : [])]
  const texts = await port.texts(ranges)
  if (!texts) return NO_HEADING_LOOKS
  return {
    headings: headings.map(({ span, node }, i) => ({ path: span.path, text: texts[i]?.text ?? "", own: textOf(node), style: texts[i]?.style ?? null })),
    bodySize: body ? (texts[texts.length - 1]?.style?.size ?? null) : null,
  }
}

/** A compile's problem, as `preview/compile.ts: Issue` lists it. */
export interface CompileIssue {
  message: string
  error: boolean
  file: string | null
  start: number | null
  end: number | null
}

/** The innermost block whose span holds byte `offset`. */
function spanAt(spans: readonly BlockSpan[], offset: number): BlockSpan | undefined {
  let best: BlockSpan | undefined
  for (const span of spans) {
    if (offset < span.start || offset >= span.end) continue
    if (!best || span.end - span.start < best.end - best.start) best = span
  }
  return best
}

/**
 * The looks of `doc` after a compile of `compiled` that drew pages of
 * `pageSizes` as the images `pages` (the preview's: crops come from these
 * unless the engine draws a page of its own for them), or `null` when `compiled` isn't `doc` serialized (the editor
 * moved on, or the preview shows other text), so its offsets mean nothing here.
 */
export async function computeLooks(
  port: LooksPort,
  doc: RichNodeJSON,
  compiled: string,
  issues: readonly CompileIssue[],
  pageSizes: readonly PageSize[],
  pages: readonly string[],
): Promise<Looks | null> {
  const serialized = await port.serialize(JSON.stringify(doc))
  if (!serialized || serialized.source !== compiled) return null
  const byPath = new Map(serialized.spans.map((span) => [pathKey(span.path), span]))
  const rendered = renderedBlocks(doc).flatMap(({ path, node }) => {
    const span = byPath.get(pathKey(path))
    return span ? [{ path, node, span }] : []
  })
  const blocks = new Map<number, BlockLook>()
  const regions = rendered.length ? await port.editorRegions(rendered.map(({ span }) => [span.start, span.end] as const)) : null
  if (regions) {
    const images = new Map(regions.pages.map((page) => [page.page, page.image]))
    rendered.forEach(({ path, node }, i) => {
      const crops = (regions.rects[i] ?? []).flatMap((rect) => {
        const image = images.get(rect.page) ?? pages[rect.page]
        const page = pageSizes[rect.page]
        if (!image || !page || rect.width <= 0 || rect.height <= 0) return []
        return [{ image, page, x: rect.x, y: rect.y, width: rect.width, height: rect.height }]
      })
      const at = rangeAt(doc, path)
      if (at) blocks.set(at.from, { source: atomSource(node), crops })
    })
  }
  const problems = new Map<number, { to: number; list: BlockProblem[] }>()
  for (const issue of issues) {
    if (issue.file !== "/doc.typ" || issue.start === null) continue
    const span = spanAt(serialized.spans, issue.start)
    const at = span && rangeAt(doc, span.path)
    if (!at) continue
    const entry = problems.get(at.from) ?? { to: at.to, list: [] }
    entry.list.push({ severity: issue.error ? "error" : "warning", message: issue.message.split("\nhint: ")[0] ?? issue.message })
    problems.set(at.from, entry)
  }
  return { blocks, problems, headings: await headingLooksOf(port, doc, serialized.spans) }
}

/** The problems of blocks other than rendered ones, as node decorations (those show theirs themselves). */
export function problemDecorations(looks: Looks): RichDecoration[] {
  return [...looks.problems].flatMap(([from, { to, list }]) => {
    if (looks.blocks.has(from)) return []
    const error = list.some((p) => p.severity === "error")
    return [{ from, to, kind: "node" as const, attrs: { class: `border-l-2 pl-2 ${error ? "border-destructive" : "border-muted-foreground"}` } }]
  })
}

/** How a raw Typst block that draws nothing displays (main's `raw-kind.ts`). */
export interface RawDisplay {
  /** A one-line comment reads as a quiet aside; a longer one (`note`) as a note. */
  kind: "comment" | "note" | "import"
  /** The text shown in place of the source. */
  text: string
}

/** A line that is only decoration: rules of `═`, `─`, `=`, `-`, `*` and the like. */
const RULE = /^[\s═─━=\-*_#~·•]+$/u

/** The text of a source made only of comments, or `undefined`. */
function commentText(source: string): string | undefined {
  const trimmed = source.trim()
  if (!trimmed) return undefined
  let lines: string[]
  if (trimmed.startsWith("/*") && trimmed.endsWith("*/") && trimmed.indexOf("*/") === trimmed.length - 2) {
    lines = trimmed.slice(2, -2).split("\n").map((line) => line.replace(/^\s*\*?\s?/, ""))
  } else {
    const raw = trimmed.split("\n").map((line) => line.trim())
    if (!raw.every((line) => !line || line.startsWith("//"))) return undefined
    lines = raw.map((line) => line.replace(/^\/\/+\s?/, ""))
  }
  const text = lines.filter((line) => !RULE.test(line)).join("\n").trim()
  return text || undefined
}

/** A package spec as a reader names it: `@preview/cetz:0.4.0` as `cetz 0.4.0`, others with their namespace. */
function sourceName(spec: string): string {
  const pkg = /^@([^/]+)\/([^:]+):(.+)$/.exec(spec)
  if (!pkg) return spec
  const [, namespace, name, version] = pkg
  return namespace === "preview" ? `${name} ${version}` : `@${namespace}/${name} ${version}`
}

/** The "Uses …" text of a source made only of `#import` lines, or `undefined`. */
function importText(source: string): string | undefined {
  const lines = source.split("\n").map((line) => line.trim()).filter(Boolean)
  if (!lines.length) return undefined
  const parts: string[] = []
  for (const line of lines) {
    const found = /^#import\s+"([^"]+)"(?:\s+as\s+([\w-]+))?\s*(?::\s*(.+?))?\s*$/.exec(line)
    if (!found) return undefined
    const [, spec = "", alias, items] = found
    const from = sourceName(spec)
    if (items?.trim() === "*") parts.push(`everything from ${from}`)
    else if (items) parts.push(`${items.replace(/\s+/g, " ")} from ${from}`)
    else parts.push(alias ? `${from} as ${alias}` : from)
  }
  return `Uses ${parts.join("; ")}`
}

/** How `source` displays when it draws nothing, or `undefined` to show it as code. */
export function rawDisplay(source: string): RawDisplay | undefined {
  const comment = commentText(source)
  if (comment !== undefined) return { kind: comment.includes("\n") ? "note" : "comment", text: comment }
  const imports = importText(source)
  return imports === undefined ? undefined : { kind: "import", text: imports }
}
