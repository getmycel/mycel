// Preview zoom as plain functions (the web app's `useZoom.ts` and
// `usePreviewZoom.ts`): the levels, stepping between them, what the pages'
// width is at a zoom, and when a remembered zoom is too wide for the pane.
// "Fit" is `null`: the pages fill the pane up to a comfortable width.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { ZOOM_MAX, ZOOM_MIN } from "../pane/prefs"

export const ZOOM_LEVELS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const

/** Points the layout draws per Typst point (Typst's 72 per inch against CSS's 96). */
export const PX_PER_PT = 96 / 72

/** The widest a page gets while fitting the pane. */
export const FIT_MAX_WIDTH = 720

/** The room around the pages inside the preview's scroll area. */
export const PAGE_PADDING = 24
export const PAGE_GAP = 16

/** A4's width in points: what a page measures until the engine says (`compileDetails`). */
export const DEFAULT_PAGE_WIDTH = 595

export const clampZoom = (value: number): number => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value))

/** The next level up or down from `scale`, or `bound` past the last one. */
export function stepZoom(scale: number, direction: 1 | -1, bound: number): number {
  const next =
    direction > 0
      ? ZOOM_LEVELS.find((level) => level > scale + 0.005)
      : [...ZOOM_LEVELS].reverse().find((level) => level < scale - 0.005)
  return next ?? bound
}

/** What the toolbar shows: "Fit" or "125%". */
export const zoomLabel = (zoom: number | null): string => (zoom === null ? "Fit" : `${Math.round(zoom * 100)}%`)

/** A page's width in layout points at `zoom` (a page `pageWidth` points wide), or fitting `room`. */
export function shownWidth(zoom: number | null, pageWidth: number, room: number): number {
  if (zoom === null) return Math.max(1, Math.min(room, FIT_MAX_WIDTH))
  return Math.max(1, pageWidth * PX_PER_PT * zoom)
}

/** The scale of the pages' natural size a page shown `shown` points wide has. */
export const scaleOf = (shown: number, pageWidth: number): number => shown / (pageWidth * PX_PER_PT)

/**
 * A remembered zoom that makes a page wider than the room it was chosen for
 * (a wider layout) fits instead: `null` then, else the zoom as it is.
 */
export function fitIfTooWide(zoom: number | null, pageWidth: number, room: number): number | null {
  if (zoom === null) return null
  return pageWidth * PX_PER_PT * zoom > room ? null : zoom
}

/** The factor a wheel's delta zooms by (`useZoomInput`): notches give ±100 or so, a touchpad small deltas. */
export function wheelFactor(delta: number, mode: "points" | "lines"): number {
  const points = mode === "lines" ? delta * 33 : delta
  return Math.exp(-points * 0.002)
}

/**
 * Where a scroll offset goes when the content under `anchor` (points from the
 * viewport's top) must stay put as the content scales by `ratio`.
 */
export const offsetAround = (offset: number, anchor: number, ratio: number): number => Math.max(0, (offset + anchor) * ratio - anchor)

/** What a key does to the zoom: Ctrl/⌘ +, - and 0 (not with Alt). */
export function zoomKey(key: string, modifiers: { control: boolean; platform: boolean; alt: boolean }): "in" | "out" | "reset" | null {
  if (!(modifiers.control || modifiers.platform) || modifiers.alt) return null
  if (key === "+" || key === "=") return "in"
  if (key === "-") return "out"
  if (key === "0") return "reset"
  return null
}
