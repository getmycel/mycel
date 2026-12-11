// The Typst engine, as the UI asks for it: compile, jumps between editor and
// preview, block regions and renders, exports, package and template lookups,
// highlighting and the block model.
//
// Shaped after the web app's engine messages (`apps/web/src/protocol.ts`), not
// after `EngineCore`: in this app Rust runs the settle loop, the preview's main
// file and the package fetches, so `setMain`, `addPackageArchive`,
// `resolveResource` and `setContext` have no TS side.
//
// Pages and crops are PNG `data:` URIs drawn at a pixel width the caller
// gives (as `Typst.compile` draws them), never SVG. Rectangles, points and
// jumps are in Typst points from a page's top left, as on main.
import { Typst, type Compiled, type Problem } from "mycel-native"

export type { Compiled, Problem }

// ---------------------------------------------------------------------------
// Types (copied from `core/packages/engine/src/index.ts`, PNG where main has SVG)
// ---------------------------------------------------------------------------

/** An engine: one per open document, made by Rust on first use. */
export type EngineId = number

/** The editor's document as JSON (ProseMirror's, Mycel's schema): what `Editor.vue` emits and Rust reads. */
export type BlockJson = string

/** A block document in Tiptap JSON form (`JSON.parse` of a `BlockJson`). */
export type BlockDoc = { type: "doc"; [key: string]: unknown }

export type Severity = "error" | "warning"

/** A compiler error or warning, as main's UI shows them. */
export interface Diagnostic {
  severity: Severity
  message: string
  hints: string[]
  /** e.g. `/doc.typ` or `@preview/foo:0.1.0/lib.typ`. */
  file: string | null
  /** Byte range `[start, end)` in `file`. */
  range: [number, number] | null
}

/** Where a block ended up in the serialized Typst. */
export interface BlockSpan {
  path: number[]
  id: string | null
  start: number
  end: number
}

/** A block document serialized, with where each block went. */
export interface Serialized {
  source: string
  spans: BlockSpan[]
}

/** A diagnostic located on a block of the serialized document. */
export interface LocatedDiagnostic {
  diagnostic: Diagnostic
  /** The block's path (`BlockSpan.path`), or `null` outside any block. */
  path: number[] | null
}

/** Where a click in the preview leads. */
export type Jump =
  /** A byte offset in a source file, e.g. `/doc.typ`. */
  | { type: "file"; file: string; offset: number }
  /** An external link. */
  | { type: "url"; url: string }
  /** An internal link: zero-based page, points from its top left. */
  | { type: "position"; page: number; x: number; y: number }

/** A point on a page: zero-based page, points from its top left. */
export interface PagePoint {
  page: number
  x: number
  y: number
}

/** A page's size in points, to turn a click on its PNG into points. */
export interface PageSize {
  width: number
  height: number
}

/** The rest of what a compile knew (`compileDetails`), as main's "rendered" message carries it. */
export interface CompileDetails {
  /** Each page's size in points (`Compiled.pages`' order), to turn a click on its PNG into points. */
  pageSizes: PageSize[]
  /** A key per page that changes with its content: crops and caches follow it. */
  pageKeys: string[]
  /** The page's files this compile read, relative to the document (`assets/photo.png`): the Files panel's "used". Complete only when `Compiled.ok`. */
  filesRead: string[]
  /** The page's `.typ` files the document includes, in reading order (depth first, each once). */
  includes: string[]
  /** What the compile gave up fetching (package specs, `font …`, URLs). */
  unresolved: string[]
  /** How long it took, in milliseconds. */
  millis: number
}

/** A rectangle on a page, in points from its top left corner. */
export interface PageRect {
  page: number
  x: number
  y: number
  width: number
  height: number
  /** The block filled this whole page (a template's cover or title page). */
  whole?: boolean
  /** The page has several text columns and this is the block's own column. */
  column?: boolean
}

/** Where a document's text sits on its widest page, in points. */
export interface TextArea {
  pageWidth: number
  /** From the page's left edge to the text. */
  left: number
  /** From the text to the page's right edge. */
  right: number
}

/**
 * A page drawn for cropping blocks from, as a PNG `data:` URI: without its
 * paper when that is plain white (ink over the editor's background, made
 * light for a dark theme), as it is when the template gives it paper of its
 * own (main's `withoutWhitePaper` and `--render-filter`, done in Rust).
 */
export interface PageImage {
  page: number
  /** PNG `data:` URI, `width` pixels wide. */
  image: string
  /** The page's size in points (every page is drawn as wide, whatever its own width). */
  size?: PageSize
}

/** `editorRegions`: where blocks are, and pages to crop them from. */
export interface EditorRegions {
  /** Per range, as `regions` gives them. */
  rects: PageRect[][]
  /** Every page a rect is on, drawn for crops (never the preview's own images), without the boxes around cropped blocks. */
  pages: PageImage[]
  /** The widest drawn area of the pages; absent when nothing is drawn. */
  textArea?: TextArea
}

/** A page of a block rendered on its own (`renderSnippet`). */
export interface SnippetPage {
  /** PNG `data:` URI, `width` pixels wide. */
  image: string
  /** The page's size in points. */
  size: PageSize
  /** The block's areas on this page (`page` is always 0). */
  rects: PageRect[]
}

/** How a run of text is set. */
export interface TextStyle {
  family: string
  /** Points. */
  size: number
  /** 100–900. */
  weight: number
  italic: boolean
  /** `#rrggbb`, when the fill is a solid colour. */
  color: string | null
}

/** The text a source range produced, and the style of its longest run. */
export interface RangeText {
  text: string
  style: TextStyle | null
}

/** How a function parameter is passed. */
export type ParamKind = "positional" | "named" | "variadic"

/** A parameter of a package function. */
export interface ParamDoc {
  /** `null` for a destructuring pattern or an anonymous sink. */
  name: string | null
  kind: ParamKind
  /** The default as Typst code, when there is one. */
  default: string | null
}

/** A function a package exports. */
export interface FunctionInfo {
  name: string
  /** Its `///` doc comment, when it has one. */
  docs: string | null
  params: ParamDoc[]
  /** Defined elsewhere and only passed on; menus of the package's functions skip it. */
  reexported?: boolean
}

/** An argument a plugin command fills in. */
export interface PluginCommandArg {
  name: string
  /** `string`, `number`, `bool` or `content`. */
  type: string
  /** Passed by position rather than by name. */
  positional: boolean
  placeholder: string | null
}

/** A slash command a plugin adds. */
export interface PluginCommand {
  /** What the slash menu matches, e.g. `github`. */
  name: string
  /** What it shows, e.g. `GitHub repo card`. */
  label: string
  description: string | null
  /** The package function it inserts a call to. */
  call: string
  args: PluginCommandArg[]
}

/** A plugin as its `[tool.mycel]` manifest describes it. */
export interface PluginManifest {
  /** The package, e.g. `@mycel/github-card:0.1.0`. */
  spec: string
  description: string | null
  /** What it may do, shown for approval when it is installed. */
  permissions: { http: string[] }
  commands: PluginCommand[]
}

/** One of a template package's starters. */
export interface TemplateChoice {
  name: string
  /** Its main file, relative to the template directory. */
  entrypoint: string
  thumbnail: string | null
}

/** A template's starter files. */
export interface TemplateStarter {
  /** The main file, relative to the template directory, e.g. `main.typ`. */
  entrypoint: string
  /** Its Typst source. */
  source: string
  /** The template directory's other files, relative to it. */
  files: { path: string; data: Uint8Array }[]
  /** The package's starters when it has more than one; empty otherwise. */
  starters: TemplateChoice[]
}

/** A compile for Typst's HTML target. */
export interface HtmlOutput {
  /** The page, or `null` if the HTML compile or export failed. */
  html: string | null
  diagnostics: Diagnostic[]
}

/**
 * A highlighted token of Typst source: `[start, end)` in UTF-16 code units of
 * the string given (so `source.slice(start, end)` is its text), and Typst's
 * highlighter tag: main's `typ-…` CSS class without the prefix (`key`, `str`,
 * `func`, `num`, `math-delim`, `math-op`, `heading`, `strong`, …). Spans are
 * in order and never overlap; a run inside a tagged node carries the
 * innermost tag, as main's nested spans show it.
 */
export interface HighlightSpan {
  start: number
  end: number
  tag: string
}

/** Byte ranges `[start, end)` in a file. */
export type Ranges = readonly (readonly [number, number])[]

// ---------------------------------------------------------------------------
// From Rust's shapes to the facade's
// ---------------------------------------------------------------------------

type NativeRect = { page: number; x: number; y: number; width: number; height: number; whole: boolean; column: boolean }
type NativeEditorRegions = {
  rects: NativeRect[][]
  pages: { page: number; image: string; size?: { width: number; height: number } | null }[]
  textArea?: { pageWidth: number; left: number; right: number } | null
}
type NativeManifest = {
  spec: string
  description?: string | null
  http: string[]
  commands: {
    name: string
    label: string
    description?: string | null
    call: string
    args: { name: string; kind: string; positional: boolean; placeholder?: string | null }[]
  }[]
}

/** `ranges` as Rust takes them: each `[start, end]`. */
function rangeList(ranges: Ranges): number[][] {
  return ranges.map(([start, end]) => [start, end])
}

function toRect(rect: NativeRect): PageRect {
  const { page, x, y, width, height } = rect
  return { page, x, y, width, height, ...(rect.whole ? { whole: true } : {}), ...(rect.column ? { column: true } : {}) }
}

function toEditorRegions(found: NativeEditorRegions): EditorRegions {
  return {
    rects: found.rects.map((rects) => rects.map(toRect)),
    pages: found.pages.map(({ page, image, size }) => ({ page, image, ...(size ? { size: { width: size.width, height: size.height } } : {}) })),
    ...(found.textArea ? { textArea: { ...found.textArea } } : {}),
  }
}

function paramKind(kind: string): ParamKind {
  if (kind === "positional" || kind === "named" || kind === "variadic") return kind
  throw new TypeError(`unknown parameter kind ${JSON.stringify(kind)}`)
}

export function toManifest(manifest: NativeManifest): PluginManifest {
  return {
    spec: manifest.spec,
    description: manifest.description ?? null,
    permissions: { http: [...manifest.http] },
    commands: manifest.commands.map((c) => ({
      name: c.name,
      label: c.label,
      description: c.description ?? null,
      call: c.call,
      args: c.args.map((a) => ({ name: a.name, type: a.kind, positional: a.positional, placeholder: a.placeholder ?? null })),
    })),
  }
}

// ---------------------------------------------------------------------------
// Engines
// ---------------------------------------------------------------------------

/** Ids below this are the shell's fixed ones (1: the open file, 2: the open page). */
const FIRST_FREE_ENGINE = 16
let nextEngine = FIRST_FREE_ENGINE

/** A fresh engine id for a new pane or document (Rust makes the engine on first use). */
export function allocateEngineId(): EngineId {
  return nextEngine++
}

/** Frees engine `engineId` and what it holds (its pane closed). */
export async function closeEngine(engineId: EngineId): Promise<void> {
  Typst.close(engineId)
}

/** Gives engine `engineId` a file at `path` (`/assets/photo.png`), replacing one there; later compiles read it. */
export function setEngineFile(engineId: EngineId, path: string, data: Uint8Array): Promise<void> {
  return Typst.setFile(engineId, path, data)
}

/** Takes file `path` from engine `engineId`; resolves whether it was there. */
export function removeEngineFile(engineId: EngineId, path: string): Promise<boolean> {
  return Typst.removeFile(engineId, path)
}

// ---------------------------------------------------------------------------
// Compile
// ---------------------------------------------------------------------------

/**
 * Compiles page `source` in engine `engineId` inside the preview's main file,
 * fetching packages and allowed `request()`s until it settles; pages are PNGs
 * `width` pixels wide. `defaultArgs` is the page's `defaultTemplateArgs`
 * (`[{ name, value }]`): the Typst text doesn't carry the default template's
 * options, so they go beside it (main's engine host compiles the block
 * document, which has them).
 */
export function compile(engineId: EngineId, source: string, width: number, defaultArgs: unknown = null): Promise<Compiled> {
  return Typst.compile(engineId, source, width, defaultArgs == null ? null : JSON.stringify(defaultArgs))
}

/** `compile` of a block document: serialized to Typst first, its default template's options beside it. */
export async function compileBlocks(engineId: EngineId, blocks: BlockJson, width: number): Promise<Compiled> {
  const attrs = (JSON.parse(blocks) as { attrs?: Record<string, unknown> }).attrs
  return compile(engineId, await toTypst(blocks), width, attrs?.defaultTemplateArgs ?? null)
}

/**
 * What engine `engineId`'s last compile knew besides its pages (main's
 * "rendered" message): page sizes, page keys, the files it read and included,
 * what it gave up fetching.
 */
export async function compileDetails(engineId: EngineId): Promise<CompileDetails> {
  const details = Typst.details(engineId)
  return {
    pageSizes: details.pageSizes.map(({ width, height }) => ({ width, height })),
    pageKeys: [...details.pageKeys],
    filesRead: [...details.filesRead],
    includes: [...details.includes],
    unresolved: [...details.unresolved],
    millis: details.millis,
  }
}

/** `Compiled.problems` as main's `Diagnostic`s (hints split back out of the message). */
export function toDiagnostics(problems: readonly Problem[]): Diagnostic[] {
  return problems.map((problem) => {
    const [message, ...hints] = problem.message.split("\nhint: ")
    const range: [number, number] | null =
      problem.start != null && problem.end != null ? [problem.start, problem.end] : null
    return {
      severity: problem.error ? "error" : "warning",
      message: message ?? "",
      hints,
      file: problem.file ?? null,
      range,
    }
  })
}

// ---------------------------------------------------------------------------
// The block model
// ---------------------------------------------------------------------------

/** The blocks of Typst `source`, for the editor. */
export async function toBlocks(source: string): Promise<BlockJson> {
  return Typst.toBlocks(source)
}

/** The Typst source of `blocks`. */
export async function toTypst(blocks: BlockJson): Promise<string> {
  return Typst.toTypst(blocks)
}

/** The Typst source of `blocks` with each block's span in it, for jumps and located diagnostics. */
export async function serialize(blocks: BlockJson): Promise<Serialized> {
  const serialized = Typst.serialize(blocks)
  return {
    source: serialized.source,
    spans: serialized.spans.map((span) => ({
      path: [...span.path],
      id: span.id ?? null,
      start: span.start,
      end: span.end,
    })),
  }
}

/** `blocks` parsed; throws a `SyntaxError` for JSON that isn't a document. */
export function parseBlocks(blocks: BlockJson): BlockDoc {
  const doc: unknown = JSON.parse(blocks)
  if (typeof doc !== "object" || doc === null || (doc as { type?: unknown }).type !== "doc") {
    throw new SyntaxError("not a block document (no `type: \"doc\"` at its root)")
  }
  return doc as BlockDoc
}

/** `doc` as the JSON Rust and the editor exchange. */
export function stringifyBlocks(doc: BlockDoc): BlockJson {
  return JSON.stringify(doc)
}

// ---------------------------------------------------------------------------
// Editor ↔ preview
// ---------------------------------------------------------------------------

/** Where a click on page `page` (zero-based) at `x`/`y` points leads, in engine `engineId`'s last compile. */
export async function jumpFromClick(engineId: EngineId, page: number, x: number, y: number): Promise<Jump | null> {
  const jump = await Typst.jumpFromClick(engineId, page, x, y)
  if (jump == null) return null
  switch (jump.kind) {
    case "file":
      if (jump.file != null && jump.offset != null) return { type: "file", file: jump.file, offset: jump.offset }
      break
    case "url":
      if (jump.url != null) return { type: "url", url: jump.url }
      break
    case "position":
      if (jump.page != null && jump.x != null && jump.y != null) {
        return { type: "position", page: jump.page, x: jump.x, y: jump.y }
      }
      break
  }
  throw new TypeError(`a jump Rust sent is incomplete: ${JSON.stringify(jump)}`)
}

/** Where byte `offset` of file `path` (`/doc.typ`) is on the pages; empty when it isn't shown. */
export async function jumpFromCursor(engineId: EngineId, path: string, offset: number): Promise<PagePoint[]> {
  return (await Typst.jumpFromCursor(engineId, path, offset)).map(({ page, x, y }) => ({ page, x, y }))
}

/** Where each byte range of file `path` is on the pages, padded by `pad` points. */
export function regions(engineId: EngineId, path: string, ranges: Ranges, pad = 0): Promise<PageRect[][]> {
  return Typst.regions(engineId, path, rangeList(ranges), pad).then((found) => found.map((rects) => rects.map(toRect)))
}

/** `regions`, plus every page a rect is on drawn `width` pixels wide for crops (`PageImage`; light ink when `dark`), and the text area. */
export function editorRegions(
  engineId: EngineId,
  path: string,
  ranges: Ranges,
  pad: number,
  width: number,
  dark: boolean,
): Promise<EditorRegions> {
  return Typst.editorRegions(engineId, path, rangeList(ranges), pad, width, dark).then(toEditorRegions)
}

/**
 * `editorRegions` with file `path` set to `source` and the document laid out
 * in one column by main file `main` (a block cropped from a multi-column page
 * shows at the text's full width), its pages drawn for crops as there. The
 * engine's own files stay as they were.
 */
export function layoutRegions(
  engineId: EngineId,
  main: string,
  path: string,
  source: string,
  ranges: Ranges,
  pad: number,
  width: number,
  dark: boolean,
): Promise<EditorRegions> {
  return Typst.layoutRegions(engineId, main, path, source, rangeList(ranges), pad, width, dark).then(toEditorRegions)
}

/**
 * The main file engine `engineId`'s last compile ran (the preview's, around
 * the page `/doc.typ`): what `layoutRegions` lays the page out under again.
 */
export function previewMain(engineId: EngineId): Promise<string> {
  return Typst.previewMain(engineId)
}

/**
 * Renders bytes `[start, end)` of `source` (file `path` under main file
 * `main`) on its own, as PNGs `width` pixels wide drawn for crops as
 * `editorRegions` draws them: a math, raw Typst or call block before the
 * next full compile.
 */
export function renderSnippet(
  engineId: EngineId,
  main: string,
  path: string,
  source: string,
  start: number,
  end: number,
  pad: number,
  width: number,
  dark: boolean,
): Promise<SnippetPage[]> {
  return Typst.renderSnippet(engineId, main, path, source, start, end, pad, width, dark).then((pages) =>
    pages.map((page) => ({
      image: page.image,
      size: { width: page.size.width, height: page.size.height },
      rects: page.rects.map(toRect),
    })),
  )
}

/** The text each byte range of file `path` produced, and its style (heading looks, body text). */
export function texts(engineId: EngineId, path: string, ranges: Ranges): Promise<RangeText[]> {
  return Typst.texts(engineId, path, rangeList(ranges)).then((found) =>
    found.map((t) => ({
      text: t.text,
      style: t.style == null ? null : { ...t.style, color: t.style.color ?? null },
    })),
  )
}

// ---------------------------------------------------------------------------
// Packages, plugins and templates
// ---------------------------------------------------------------------------

/** The functions package `spec` exports (the template's, for its options), fetched first if needed. */
export function packageFunctions(engineId: EngineId, spec: string): Promise<FunctionInfo[]> {
  return Typst.packageFunctions(engineId, spec).then((found) => found.map(functionInfo))
}

/** The functions Typst `code` defines with `#let f(..) = ..`: a template the page defines in its own preamble. */
export function definedFunctions(code: string): FunctionInfo[] {
  return Typst.definedFunctions(code).map(functionInfo)
}

function functionInfo(f: ReturnType<typeof Typst.definedFunctions>[number]): FunctionInfo {
  return {
    name: f.name,
    docs: f.docs ?? null,
    params: f.params.map((p) => ({ name: p.name ?? null, kind: paramKind(p.kind), default: p.default ?? null })),
    ...(f.reexported ? { reexported: true } : {}),
  }
}

/** The packages engine `engineId`'s last compile used (`@preview/x:1.0.0`). */
export function usedPackages(engineId: EngineId): Promise<string[]> {
  return Typst.usedPackages(engineId)
}

/** Package `spec`'s plugin manifest, fetched first if needed; rejects when it isn't a usable plugin, saying why. */
export function pluginManifest(spec: string): Promise<PluginManifest> {
  return Typst.pluginManifest(spec).then(toManifest)
}

/** The manifests of the plugins Mycel ships (`core/plugins`, built into the app). */
export function builtinPlugins(): Promise<PluginManifest[]> {
  return Typst.builtinPlugins().then((found) => found.map(toManifest))
}

/** Template `spec`'s starter (`entrypoint` picks one of several; else the package's own). */
export function templateStarter(spec: string, entrypoint?: string): Promise<TemplateStarter> {
  return Typst.templateStarter(spec, entrypoint ?? null).then((starter) => ({
    entrypoint: starter.entrypoint,
    source: starter.source,
    files: starter.files.map(({ path, data }) => ({ path, data })),
    starters: starter.starters.map((c) => ({ name: c.name, entrypoint: c.entrypoint, thumbnail: c.thumbnail ?? null })),
  }))
}

/** File `path` of template `spec`'s template directory; `null` when it has none there. */
export function templateFile(spec: string, path: string): Promise<Uint8Array | null> {
  return Typst.templateFile(spec, path)
}

/**
 * The font files the engines use for `family` (lowercase), one per face, so
 * the editor can `registerFont` them and show a page's font as the preview
 * does; empty when the engines have none of that name.
 */
export function fontFaces(family: string): Promise<Uint8Array[]> {
  return Typst.fontFaces(family)
}

// ---------------------------------------------------------------------------
// Export and highlighting
// ---------------------------------------------------------------------------

/** Engine `engineId`'s last successful compile as PDF. */
export function exportPdf(engineId: EngineId): Promise<Uint8Array> {
  return Typst.pdf(engineId)
}

/** Engine `engineId`'s sources compiled for Typst's HTML target. */
export async function exportHtml(engineId: EngineId): Promise<HtmlOutput> {
  const output = await Typst.html(engineId)
  return { html: output.html ?? null, diagnostics: toDiagnostics(output.problems) }
}

/** Typst `source` as highlighted tokens (`math`: the inside of an equation). */
export async function highlight(source: string, math = false): Promise<HighlightSpan[]> {
  return Typst.highlight(source, math).map(({ start, end, tag }) => ({ start, end, tag }))
}

// ---------------------------------------------------------------------------
// Pure helpers (copied from `@mycel/engine`)
// ---------------------------------------------------------------------------

/** Above this many cells (text × source characters), alignment falls back to a greedy match. */
const MAX_ALIGN_CELLS = 4_000_000

/**
 * How many characters of a block's Typst `source` come before the point that
 * matches the end of `textPrefix`, the block's plain text up to a caret
 * (aligned by their longest common subsequence).
 */
export function sourceOffsetFromText(textPrefix: string, source: string): number {
  const txt = [...textPrefix]
  const src = [...source]
  if (txt.length * src.length > MAX_ALIGN_CELLS) {
    let j = 0
    for (const c of txt) {
      while (j < src.length && src[j] !== c) j++
      if (j < src.length) j++
    }
    return j
  }
  let row = new Array<number>(src.length + 1).fill(0)
  for (const c of txt) {
    const next = new Array<number>(src.length + 1).fill(0)
    for (let j = 1; j <= src.length; j++) {
      next[j] = c === src[j - 1] ? row[j - 1]! + 1 : Math.max(row[j]!, next[j - 1]!)
    }
    row = next
  }
  const best = row[src.length]
  return row.findIndex((length) => length === best)
}

/**
 * The byte offset in the serialized document (`source`, UTF-8) of a caret
 * given as the path of the block it is in and that textblock's text before
 * it; `undefined` when no span lies on the path.
 */
export function cursorOffset(
  spans: readonly BlockSpan[],
  source: Uint8Array,
  path: readonly number[],
  textBefore: string,
): number | undefined {
  let best: BlockSpan | undefined
  for (const span of spans) {
    if (span.path.length > path.length || !span.path.every((index, i) => index === path[i])) continue
    if (!best || span.path.length > best.path.length) best = span
  }
  if (!best) return undefined
  const block = new TextDecoder().decode(source.subarray(best.start, best.end))
  const chars = sourceOffsetFromText(textBefore, block)
  return best.start + new TextEncoder().encode([...block].slice(0, chars).join("")).length
}

/** The innermost block whose serialized source contains byte `offset`, or `undefined`. */
export function blockAt(spans: readonly BlockSpan[], offset: number): BlockSpan | undefined {
  let best: BlockSpan | undefined
  for (const span of spans) {
    if (offset < span.start || offset >= span.end) continue
    if (!best || span.end - span.start < best.end - best.start) best = span
  }
  return best
}

/** Diagnostics in `docFile` located on the innermost block containing their start; the rest get `path: null`. */
export function locateDiagnostics(
  diagnostics: readonly Diagnostic[],
  spans: readonly BlockSpan[],
  docFile = "/doc.typ",
): LocatedDiagnostic[] {
  return diagnostics.map((diagnostic) => {
    const start = diagnostic.file === docFile ? diagnostic.range?.[0] : undefined
    const span = start === undefined ? undefined : blockAt(spans, start)
    return { diagnostic, path: span?.path ?? null }
  })
}
