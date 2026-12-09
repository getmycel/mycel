// A pane's preview as the pane, its strip, the header and the commands see
// it: the compile pipeline (`compile.ts`), the zoom, where the pages lie, the
// scroll, and the marker `show-caret` leaves. One per pane, made once for the
// pane's life, on the pane's own engine.
//
// The pages are laid out by the view (`PreviewPane.vue`), which reports where
// each landed (`placePage`) and the scroll (`scrolled`); geometry here turns
// a point on a page (Typst points) into a place in the scroll content and back.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { pixelRatio } from "nsh"
import { shallowRef } from "nsh-vue"
import { derived } from "./derived"
import { previewZoom } from "../pane/prefs"
import { createCompile, type CompileOptions } from "./compile"
import type { PagePoint } from "./port"
import {
  DEFAULT_PAGE_WIDTH,
  PAGE_PADDING,
  clampZoom,
  fitIfTooWide,
  offsetAround,
  scaleOf,
  shownWidth,
  stepZoom,
  zoomLabel,
} from "./zoom"

export interface SessionOptions extends CompileOptions {
  /** Device pixels per layout point; the screen's by default. */
  pixelRatio?: () => number
}

/** Where a page lies in the scroll content, in layout points. */
export interface PagePlace {
  top: number
  left: number
  width: number
  height: number
}

/** The point `show-caret` marks, until its fade ends. */
export interface Marker extends PagePoint {
  id: number
  /** Fading in or out. */
  shown: boolean
}

/** What the view lets the session do to it. */
export interface PreviewView {
  /** Scrolls the content to `offset` points. */
  scrollTo(offset: number, animated: boolean): void
}

export type PreviewSession = ReturnType<typeof createPreviewSession>

/** How long the marker stays, and when it starts to fade. */
export const MARKER_HOLD = 1200
export const MARKER_END = 1600

export function createPreviewSession(options: SessionOptions) {
  const compile = createCompile(options)
  const ratio = options.pixelRatio ?? (() => pixelRatio())

  // ---- Layout facts the view reports -------------------------------------

  /** The scroll area's width. */
  const room = shallowRef(0)
  /** The scroll area's height. */
  const viewport = shallowRef(0)
  const scrollTop = shallowRef(0)
  const places = shallowRef<readonly PagePlace[]>([])
  const view = shallowRef<PreviewView | null>(null)

  /** A page's width in Typst points, from the engine, else A4's. */
  const pageWidth = (page = 0): number => compile.details.value?.pageSizes[page]?.width ?? DEFAULT_PAGE_WIDTH
  const pageHeight = (page = 0): number | null => compile.details.value?.pageSizes[page]?.height ?? null

  // ---- Zoom ----------------------------------------------------------------

  /** This pane's own choice (or fit, for a remembered zoom too wide for it); until then the remembered one. */
  const own = shallowRef<{ zoom: number | null } | null>(null)
  const zoom = derived(() => (own.value ? own.value.zoom : previewZoom.get()))
  const label = derived(() => zoomLabel(zoom.value))
  /** A page's width in layout points as shown now. */
  const width = derived(() => shownWidth(zoom.value, pageWidth(), Math.max(0, room.value - PAGE_PADDING * 2)))
  /** What Rust draws the pages at: as many pixels as they show. */
  const pixels = derived(() => (room.value > 0 ? Math.round(width.value * ratio()) : 0))
  /** The scale of the pages' natural size shown now (for stepping from "Fit"). */
  const scale = derived(() => scaleOf(width.value, pageWidth()))

  /** A remembered zoom too wide for the pane fits instead, once there is a page and a width to measure (not remembered). */
  function fitRemembered() {
    if (own.value || room.value <= 0 || !compile.details.value) return
    const remembered = previewZoom.get()
    if (remembered === null) return
    const fitted = fitIfTooWide(remembered, pageWidth(), room.value - PAGE_PADDING * 2)
    if (fitted === null) own.value = { zoom: null }
  }

  /**
   * Changes the zoom (`null`: fit), keeping the content under `anchor` (points
   * from the viewport's top; the middle by default) where it is.
   */
  function setZoom(next: number | null, anchor = viewport.value / 2) {
    const before = width.value
    own.value = { zoom: next === null ? null : clampZoom(next) }
    previewZoom.set(own.value.zoom)
    const after = width.value
    if (before > 0 && after !== before) view.value?.scrollTo(offsetAround(scrollTop.value, anchor, after / before), false)
  }

  const step = (direction: 1 | -1, anchor?: number) => setZoom(stepZoom(scale.value, direction, direction > 0 ? 4 : 0.25), anchor)

  // ---- Geometry ------------------------------------------------------------

  /** A page's scroll-content place from where its view laid out. */
  function placePage(page: number, place: PagePlace) {
    const list = places.value.slice()
    list[page] = place
    places.value = list
  }

  /** Layout points per Typst point on page `page`. */
  const pointScale = (page: number): number => {
    const place = places.value[page]
    return place ? place.width / pageWidth(page) : PX_FALLBACK
  }

  /** Where Typst point `x`, `y` of `page` is in the scroll content, or `null` while the page isn't laid out. */
  function contentPoint(page: number, x: number, y: number): { left: number; top: number } | null {
    const place = places.value[page]
    if (!place) return null
    const s = pointScale(page)
    return { left: place.left + x * s, top: place.top + y * s }
  }

  /** The Typst point a press `x`, `y` layout points into page `page` is on. */
  function pointOn(page: number, x: number, y: number): { x: number; y: number } {
    const s = pointScale(page)
    return { x: x / s, y: y / s }
  }

  // ---- The marker ----------------------------------------------------------

  const marker = shallowRef<Marker | null>(null)
  let markerId = 0
  let markerTimers: ReturnType<typeof setTimeout>[] = []

  function mark(point: PagePoint) {
    for (const t of markerTimers) clearTimeout(t)
    const id = ++markerId
    marker.value = { ...point, id, shown: false }
    // In the next turn, so its opacity changes from nothing and the fade plays.
    markerTimers = [
      setTimeout(() => marker.value?.id === id && (marker.value = { ...marker.value, shown: true }), 16),
      setTimeout(() => marker.value?.id === id && (marker.value = { ...marker.value, shown: false }), MARKER_HOLD),
      setTimeout(() => marker.value?.id === id && (marker.value = null), MARKER_END),
    ]
  }

  // ---- What the pane says to the user ----------------------------------------

  /** A short line the strip shows for a moment ("The caret's text isn't in the preview."). */
  const note = shallowRef<string | null>(null)
  let noteTimer: ReturnType<typeof setTimeout> | undefined
  function say(text: string) {
    note.value = text
    clearTimeout(noteTimer)
    noteTimer = setTimeout(() => (note.value = null), 3000)
  }

  return {
    engine: options.engine,
    compile,
    // layout
    room,
    viewport,
    scrollTop,
    places,
    view,
    pageWidth,
    pageHeight,
    placePage,
    contentPoint,
    pointOn,
    // zoom
    zoom,
    label,
    width,
    pixels,
    scale,
    fitRemembered,
    setZoom,
    zoomIn: (anchor?: number) => step(1, anchor),
    zoomOut: (anchor?: number) => step(-1, anchor),
    /** Back to fitting the pane. */
    resetZoom: () => setZoom(null),
    // marker and notes
    marker,
    mark,
    note,
    say,
    dispose() {
      compile.dispose()
      for (const t of markerTimers) clearTimeout(t)
      clearTimeout(noteTimer)
    },
  }
}

/** Layout points per Typst point before a page is laid out. */
const PX_FALLBACK = 96 / 72
