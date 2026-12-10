// The editor zoom (main's `useEditorZoom.ts`): a scale of the document column
// and its text, 100% by default, from 50% to 300% in the preview's steps.
// Ctrl/⌘ +, − and 0 in the editor and Ctrl/⌘ + wheel over it change it; the
// choice is remembered on the device under main's key, `mycel.editorZoom`,
// and every editor in the window follows it.
//
// NSH has no CSS zoom, so the zoom is applied as sizes: the column's width
// (46rem at 100%, centred), the text sizes of the editor's nodes, and the
// rendered blocks' scale (`SourceAtom.vue`). Positions keep meaning content
// points (`nodeRect`, the handle, the scroll), which a transform would break.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { RichEditorPlugin } from "nsh/base"
import { stored } from "../pane/prefs"
import { stepZoom } from "../preview/zoom"

export const EDITOR_ZOOM_MIN = 0.5
export const EDITOR_ZOOM_MAX = 3
/** The column's widest at 100%: main's `max-w-[46rem]`. */
export const COLUMN_MAX = 736
/** The least room beside the text (`px-10`). */
export const COLUMN_GUTTER = 40

const STORAGE_KEY = "mycel.editorZoom"

export const clampEditorZoom = (value: number): number => Math.min(EDITOR_ZOOM_MAX, Math.max(EDITOR_ZOOM_MIN, value))

/** A stored editor zoom, 1 for anything else. */
export function parseEditorZoom(raw: string | null): number {
  if (raw === null) return 1
  const value = Number(raw)
  return value >= EDITOR_ZOOM_MIN && value <= EDITOR_ZOOM_MAX ? value : 1
}

/** The window's editor zoom; 1 (forgotten) is the default. */
export const editorZoom = stored<number>(STORAGE_KEY, 1, parseEditorZoom, (zoom) => (zoom === 1 ? null : String(zoom)))

/** The zoom a step up or down from `zoom` gives. */
export const steppedZoom = (zoom: number, direction: 1 | -1): number =>
  stepZoom(zoom, direction, direction > 0 ? EDITOR_ZOOM_MAX : EDITOR_ZOOM_MIN)

/** What a key the editor took does: Ctrl/⌘ = and + zoom in, − out, 0 back to 100%. */
export const ZOOM_KEYS: Record<string, "in" | "out" | "reset"> = {
  "Mod-=": "in",
  "Mod-+": "in",
  "Mod-Shift-=": "in",
  "Mod--": "out",
  "Mod-0": "reset",
}

/** Changes the window's editor zoom by `action`. */
export function zoomEditor(action: "in" | "out" | "reset"): void {
  const now = editorZoom.get()
  editorZoom.set(action === "reset" ? 1 : steppedZoom(now, action === "in" ? 1 : -1))
}

/** The editor's zoom keys, as a plugin of its extensions. */
export function zoomKeysPlugin(): RichEditorPlugin {
  const plugin = new RichEditorPlugin("mycelZoomKeys").captureKeys(Object.keys(ZOOM_KEYS), (key) => {
    const action = ZOOM_KEYS[key]
    if (action) zoomEditor(action)
  })
  plugin.capturing = true
  return plugin
}

/** The room beside the text in a pane `width` points wide: what centres a column of at most `COLUMN_MAX` at `zoom`. */
export function columnGutter(width: number, zoom: number): number {
  return Math.max(COLUMN_GUTTER, Math.floor((width - COLUMN_MAX * zoom) / 2))
}

/** A Tailwind text size class scaled by `zoom`: `size` and `leading` in points at 100%. */
export const sizedText = (size: number, leading: number, zoom: number): string =>
  `text-[${Math.round(size * zoom * 10) / 10}px] leading-[${Math.round(leading * zoom * 10) / 10}px]`
