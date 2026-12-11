// Navigation between a pane's editor and its preview, both ways (the web app's
// `usePreviewJump.ts`):
//
// - Preview to editor: a click on a page selects and highlights its block.
// - Editor to preview: with both sides showing, the preview follows the caret
//   when it moves; `showCaret` centres and marks the caret's place.
// - Editor scroll to preview: with Follow on, the preview follows the editor's
//   scrolling as it goes: where each top-level block is drawn is read once a
//   compile, and the editor's offset is placed between the blocks around it
//   (`previewOffset`). A scroll the app makes itself (a click revealing its
//   block) isn't followed, or the preview would move away from what was clicked.
//
// It talks to the editor only through its bridge (`editor-bridge.ts`), to the
// engine only through the port, and to the preview through its session.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { blockAt, cursorOffset } from "../native/engine"
import type { BlockPlace, EditorBridge, Stop } from "../pane/editor-bridge"
import type { ViewMode } from "../shell/layout"
import type { Issue } from "./compile"
import { enginePort, type Jump, type PagePoint, type PageRect, type Serialized } from "./port"
import type { PreviewSession } from "./session"

/** The page's file in the engine: Mycel's preview compiles the page as `/doc.typ`. */
export const DOC_FILE = "/doc.typ"

/** How long the caret rests before the preview follows it. */
export const FOLLOW_DELAY = 200
/** How long the editor's scrolling rests before the preview follows a last time. */
export const SCROLL_IDLE = 120
/** The line below each side's top that is kept showing the same place. */
export const PROBE_TOP = 48

/** A block's top in the editor's content and in the preview's. */
export interface Anchor {
  editor: number
  preview: number
}

/**
 * Where editor offset `y` falls in the preview: between the blocks around it,
 * as far along as it is in the editor. A block drawn above the one before it
 * (a float, a figure placed at a page's top) is left out, so the preview
 * never runs backwards while the editor goes on. `null` without anchors.
 */
export function previewOffset(anchors: readonly Anchor[], y: number): number | null {
  const sorted = [...anchors].sort((a, b) => a.editor - b.editor)
  const kept: Anchor[] = []
  for (const anchor of sorted) {
    const last = kept[kept.length - 1]
    if (last && (anchor.preview < last.preview || anchor.editor <= last.editor)) continue
    kept.push(anchor)
  }
  const first = kept[0]
  if (!first) return null
  if (y <= first.editor) return first.preview - (first.editor - y)
  for (let i = 0; i + 1 < kept.length; i++) {
    const a = kept[i]!
    const b = kept[i + 1]!
    if (y < b.editor) return a.preview + ((y - a.editor) / (b.editor - a.editor)) * (b.preview - a.preview)
  }
  const last = kept[kept.length - 1]!
  return last.preview + (y - last.editor)
}

/** The first place a block is drawn: its earliest page, its top there. */
export function firstRect(rects: readonly PageRect[]): PageRect | undefined {
  let best: PageRect | undefined
  for (const rect of rects) {
    if (!best || rect.page < best.page || (rect.page === best.page && rect.y < best.y)) best = rect
  }
  return best
}
/** How long after a reveal the editor's own scrolling isn't followed. */
export const QUIET = 700

/** Where a pane's preview leads its user. */
export interface JumpOptions {
  session: PreviewSession
  /** The pane's editor, `null` while it has none. */
  bridge: () => EditorBridge | null
  /** The pane's view mode (read when needed). */
  mode: () => ViewMode
  /** Whether the Follow toggle is on. */
  follow: () => boolean
  /** Opens the page a `mycel://page/<id>` link names. */
  openPage: (id: string) => void
  /** Opens a link outside the app. */
  openUrl: (url: string) => void
  /** Shows the preview side (the pane's mode becomes Editor and preview). */
  showPreview: () => void
  /**
   * The pane's Typst source, while it shows (source mode): takes a jump to
   * byte `offset` of `file` and says whether it did. The block editor gets the
   * jumps it doesn't take.
   */
  source?: (file: string, offset: number) => boolean
  /**
   * Whether the pane's Typst source shows. The block editor stays mounted
   * under it, hidden, and its scrolls and places there aren't the reader's.
   */
  sourceOpen?: () => boolean
  now?: () => number
}

const PAGE_LINK = "mycel://page/"

/** The page a link names, if it is a page link. */
export function pageLinkId(url: string): string | undefined {
  if (!url.startsWith(PAGE_LINK)) return undefined
  return url.slice(PAGE_LINK.length).split(/[?#]/)[0] || undefined
}

export type Jumps = ReturnType<typeof createJumps>

export function createJumps(options: JumpOptions) {
  const { session } = options
  const port = enginePort
  const now = options.now ?? (() => Date.now())
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()

  /** Until when scrolls of the editor are the app's own, not followed. */
  let quietUntil = 0
  let scrollTimer: ReturnType<typeof setTimeout> | undefined
  let followTimer: ReturnType<typeof setTimeout> | undefined
  let stops: Stop[] = []

  /** The editor's blocks serialized; `null` without an editor or where Rust can't say yet. */
  async function serialized(bridge: EditorBridge): Promise<{ result: Serialized; bytes: Uint8Array } | null> {
    const result = await port().serialize(bridge.blocks())
    return result ? { result, bytes: encoder.encode(result.source) } : null
  }

  /** The preview's point of block `path` (its start, or after `text` in it), or `null`. */
  async function pointOfBlock(bridge: EditorBridge, path: number[], text: string): Promise<PagePoint | null> {
    const ser = await serialized(bridge)
    if (!ser) return null
    const offset = cursorOffset(ser.result.spans, ser.bytes, path, text)
    if (offset === undefined) return null
    return (await port().jumpFromCursor(session.engine(), DOC_FILE, offset))[0] ?? null
  }

  // ---- Preview to editor ---------------------------------------------------

  /** A click on page `page` at `x`, `y` Typst points. */
  async function click(page: number, x: number, y: number): Promise<void> {
    const target = await port().jumpFromClick(session.engine(), page, x, y)
    if (target) await follow(target)
  }

  async function follow(target: Jump): Promise<void> {
    if (target.type === "url") {
      const id = pageLinkId(target.url)
      if (id) options.openPage(id)
      else options.openUrl(target.url)
      return
    }
    if (target.type === "position") {
      const place = session.contentPoint(target.page, 0, target.y)
      if (place) session.view.value?.scrollTo(Math.max(0, place.top - 24), true)
      return
    }
    if (options.source?.(target.file, target.offset)) {
      if (options.mode() === "preview") options.showPreview()
      return
    }
    if (target.file !== DOC_FILE) return
    const bridge = options.bridge()
    if (!bridge) return
    const ser = await serialized(bridge)
    const span = ser ? blockAt(ser.result.spans, target.offset) : undefined
    if (!ser || !span) return
    const prefix = decoder.decode(ser.bytes.subarray(span.start, Math.min(target.offset, span.end)))
    await reveal(span.path, prefix)
  }

  /** Selects, scrolls to and highlights the block at `path`; shows the editor's side first if it was hidden. */
  async function reveal(path: readonly number[], prefix?: string): Promise<boolean> {
    const bridge = options.bridge()
    if (!bridge) return false
    if (options.mode() === "preview") options.showPreview()
    // The editor scrolls to the block; the preview mustn't follow it away from the click.
    quietUntil = Infinity
    clearTimeout(scrollTimer)
    try {
      return await bridge.revealBlock(path, prefix)
    } finally {
      quietUntil = now() + QUIET
    }
  }

  // ---- Editor to preview -----------------------------------------------------

  /** Scrolls so `point` shows; with `centre` it is centred and marked. */
  function showPoint(point: PagePoint, centre: boolean) {
    const target = session.contentPoint(point.page, point.x, point.y)
    if (!target) return
    const margin = 48
    const top = session.scrollTop.value
    const visible = target.top - margin >= top && target.top + margin <= top + session.viewport.value
    if (centre || !visible) session.view.value?.scrollTo(Math.max(0, target.top - session.viewport.value / 3), centre)
    if (centre) session.mark(point)
  }

  /** The caret's place in the preview; with `centre` it is shown and marked even in view. */
  async function showCaret(centre: boolean): Promise<void> {
    const bridge = options.bridge()
    const caret = bridge?.caret()
    if (!bridge || !caret) return
    if (centre && options.mode() === "edit") options.showPreview()
    const point = await pointOfBlock(bridge, caret.path, caret.text)
    if (!point) {
      if (centre) session.say("The caret's text isn't in the preview.")
      return
    }
    showPoint(point, centre)
  }

  // ---- Errors ----------------------------------------------------------------

  /** The block each issue of `/doc.typ` points at (by path), `null` where it is outside any block or Rust can't say. */
  async function locate(issues: readonly Issue[]): Promise<(number[] | null)[]> {
    const bridge = options.bridge()
    const ser = bridge ? await serialized(bridge) : null
    return issues.map((i) => {
      const span = ser && i.file === DOC_FILE && i.start !== null ? blockAt(ser.result.spans, i.start) : undefined
      return span?.path ?? null
    })
  }

  /** Selects the block of the first error that has one; else says the first error's message. */
  async function revealFirstError(): Promise<void> {
    const errors = session.compile.errors.value
    if (!errors.length) return
    const paths = await locate(errors)
    const at = paths.findIndex((path) => path !== null)
    const path = at >= 0 ? paths[at] : undefined
    if (path && (await reveal(path))) return
    session.say(errors[0]?.message ?? "")
  }

  // ---- Following the editor's scroll -------------------------------------------

  const following = () => options.follow() && options.mode() === "split" && !options.sourceOpen?.()

  /** Where each top-level block is drawn (by its index), for the compile of `anchorsFor`. */
  let anchors: ReadonlyMap<number, PagePoint> = new Map()
  /** The source the anchors were read for. */
  let anchorsFor: string | null = null
  let anchorsLoading: Promise<void> | null = null

  /** Reads where the top-level blocks are drawn, once per compile, when the editor's blocks are what was compiled. */
  function loadAnchors(bridge: EditorBridge): Promise<void> {
    const compiled = session.compile.compiled.value
    if (compiled === anchorsFor || !compiled) return Promise.resolve()
    anchorsLoading ??= (async () => {
      try {
        const ser = await serialized(bridge)
        // Offsets are into what was compiled: an edit not compiled yet waits for its compile.
        if (!ser || ser.result.source !== compiled) return
        const top = ser.result.spans.filter((span) => span.path.length === 1)
        const rects = await port().regions(session.engine(), DOC_FILE, top.map((span) => [span.start, span.end] as const))
        const next = new Map<number, PagePoint>()
        top.forEach((span, i) => {
          const first = firstRect(rects[i] ?? [])
          if (first) next.set(span.path[0]!, { page: first.page, x: first.x, y: first.y })
        })
        anchors = next
        anchorsFor = compiled
      } finally {
        anchorsLoading = null
      }
    })()
    return anchorsLoading
  }

  /** The editor's top-level blocks where it last laid them out, in its content's points. */
  let places: readonly BlockPlace[] = []
  let placesLoading: Promise<void> | null = null
  /** Asked for again while a read was running: read once more after it. */
  let placesAgain = false

  /** Reads the anchors and the editor's places, one read at a time, then follows with them. */
  function refreshPlaces(bridge: EditorBridge): Promise<void> {
    if (placesLoading) {
      placesAgain = true
      return placesLoading
    }
    placesLoading = (async () => {
      try {
        await loadAnchors(bridge)
        places = await bridge.places()
      } finally {
        placesLoading = null
      }
      applyScroll()
      if (placesAgain) {
        placesAgain = false
        await refreshPlaces(bridge)
      }
    })()
    return placesLoading
  }

  /** Scrolls the preview so its top shows what the editor's top shows, from the places read last. */
  function applyScroll(): void {
    const bridge = options.bridge()
    if (!bridge || !following() || now() < quietUntil) return
    const scroll = bridge.scroll()
    // At the very top, the preview goes to its top too.
    if (scroll.offset <= 0) {
      if (session.scrollTop.value > 0) session.view.value?.scrollTo(0, false)
      return
    }
    const pairs: Anchor[] = []
    for (const place of places) {
      const index = place.path.length === 1 ? place.path[0]! : -1
      const point = anchors.get(index)
      const target = point && session.contentPoint(point.page, point.x, point.y)
      if (target) pairs.push({ editor: place.top, preview: target.top })
    }
    const line = previewOffset(pairs, scroll.offset + PROBE_TOP)
    if (line === null) return
    const top = Math.max(0, line - PROBE_TOP)
    if (Math.abs(top - session.scrollTop.value) < 0.5) return
    session.view.value?.scrollTo(top, false)
  }

  /** Lines the preview up with the editor, with its places read anew. */
  async function followTop(): Promise<void> {
    const bridge = options.bridge()
    if (!bridge || !following() || now() < quietUntil) return
    await refreshPlaces(bridge)
  }

  /**
   * Follows each scroll of the editor with its places read anew: the editor
   * refines its blocks' heights as it lays out more of the document, and
   * places a moment old would move the preview in a jump once corrected.
   * Once more when it rests.
   */
  function onEditorScroll() {
    const bridge = options.bridge()
    if (!bridge || !following() || now() < quietUntil) return
    void refreshPlaces(bridge)
    clearTimeout(scrollTimer)
    scrollTimer = setTimeout(() => void refreshPlaces(bridge), SCROLL_IDLE)
  }

  /**
   * The block editor shows again after the Typst source: it lays the
   * document out anew and goes back to its place in steps, which aren't
   * followed. The preview lines up once it rests.
   */
  function sourceClosed() {
    quietUntil = now() + QUIET
    clearTimeout(scrollTimer)
    scrollTimer = setTimeout(() => void followTop(), QUIET)
  }

  function onCaretMove() {
    if (options.mode() !== "split" || options.sourceOpen?.()) return
    clearTimeout(followTimer)
    followTimer = setTimeout(() => void showCaret(false), FOLLOW_DELAY)
  }

  /**
   * Listens to the pane's editor (call again when its bridge changes: the
   * earlier listeners are dropped).
   */
  function attach(): void {
    detach()
    const bridge = options.bridge()
    if (!bridge) return
    stops = [bridge.onScroll(onEditorScroll), bridge.onCaretMove(onCaretMove)]
  }

  function detach(): void {
    for (const stop of stops) stop()
    stops = []
    clearTimeout(scrollTimer)
    clearTimeout(followTimer)
  }

  return {
    click,
    follow,
    reveal,
    showCaret,
    locate,
    revealFirstError,
    followTop,
    sourceClosed,
    attach,
    detach,
    /** Turning Follow on (or showing the preview beside the editor) lines them up at once. */
    lineUp: () => void followTop(),
  }
}
