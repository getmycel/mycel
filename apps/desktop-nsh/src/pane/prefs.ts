// What the preview and the rail remember on the device, under the web app's
// own keys and formats (`mycel.previewZoom`, `mycel:preview-follow`,
// `mycel:files-rail`, `mycel:rail-tab`, `mycel:files-rail-width`), so a
// choice means the same in both apps. One value for the window: every pane
// follows it. Each reads once (`startPanePrefs`, from the first pane that
// needs it) and shows its default until then; a failed store only means the
// choice isn't remembered.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { Storage } from "nsh"
import { shallowRef } from "nsh-vue"

// ---------------------------------------------------------------------------
// Parsing and writing (pure)
// ---------------------------------------------------------------------------

export const ZOOM_MIN = 0.25
export const ZOOM_MAX = 4

/** A stored preview zoom, or `null` (fit the pane) for anything else. */
export function parseZoom(raw: string | null): number | null {
  if (raw === null) return null
  const value = Number(raw)
  return value >= ZOOM_MIN && value <= ZOOM_MAX ? value : null
}

/** Follow is on unless it was stored as `"0"`. */
export const parseFollow = (raw: string | null): boolean => raw !== "0"

export type RailTab = "contents" | "files"

/** The rail's tab: the stored one, else Contents. */
export const parseRailTab = (raw: string | null): RailTab => (raw === "files" ? "files" : "contents")

/** A stored rail fold: `null` while the user hasn't chosen. */
export const parseFolded = (raw: string | null): boolean | null => (raw === "1" ? true : raw === "0" ? false : null)

export const RAIL_WIDTH = { initial: 224, min: 160, max: 480 } as const

export type RailSide = "left" | "right"

/** The rail's side of the editor: the stored one, else left (main has it on the right; Settings offers both). */
export const parseRailSide = (raw: string | null): RailSide => (raw === "right" ? "right" : "left")

/** A stored rail width, kept within its range. */
export function parseRailWidth(raw: string | null): number {
  const value = Number(raw)
  return Number.isFinite(value) && value > 0
    ? Math.round(Math.min(RAIL_WIDTH.max, Math.max(RAIL_WIDTH.min, value)))
    : RAIL_WIDTH.initial
}

// ---------------------------------------------------------------------------
// The stored values
// ---------------------------------------------------------------------------

interface Stored<T> {
  /** The value now (reactive: read it in a binding or a computed). */
  get(): T
  /** Shows `next` at once and remembers it. */
  set(next: T): void
  /** Reads the stored value (once). */
  load(): Promise<void>
}

export function stored<T>(key: string, fallback: T, parse: (raw: string | null) => T, write: (value: T) => string | null): Stored<T> {
  const state = shallowRef<T>(fallback)
  /** A choice made before the read came back wins over it. */
  let touched = false
  let loading: Promise<void> | null = null
  return {
    get: () => state.value,
    set(next) {
      touched = true
      state.value = next
      const raw = write(next)
      const done = raw === null ? Storage.removeItem(key) : Storage.setItem(key, raw)
      done.catch((error: unknown) => console.warn(`couldn't remember ${key}:`, error))
    },
    load() {
      loading ??= Storage.getItem(key).then(
        (raw) => {
          if (!touched) state.value = parse(raw)
        },
        () => undefined,
      )
      return loading
    },
  }
}

export const KEYS = {
  zoom: "mycel.previewZoom",
  follow: "mycel:preview-follow",
  railFolded: "mycel:files-rail",
  railTab: "mycel:rail-tab",
  railWidth: "mycel:files-rail-width",
  /** The NSH app's own: the web app has no such choice. */
  railSide: "mycel-nsh:rail-side",
} as const

/** The preview's zoom as a scale of the pages' natural size, or `null` to fit the pane. */
export const previewZoom = stored<number | null>(KEYS.zoom, null, parseZoom, (zoom) => (zoom === null ? null : String(zoom)))

/** Whether the preview follows the editor's scroll. */
export const previewFollow = stored<boolean>(KEYS.follow, true, parseFollow, (on) => (on ? null : "0"))

/** Whether the document rail is folded to its strip; `null` until the user chooses. */
export const railFolded = stored<boolean | null>(KEYS.railFolded, null, parseFolded, (folded) =>
  folded === null ? null : folded ? "1" : "0",
)

export const railTab = stored<RailTab>(KEYS.railTab, "contents", parseRailTab, (tab) => tab)

export const railWidth = stored<number>(KEYS.railWidth, RAIL_WIDTH.initial, parseRailWidth, String)

/** Which side of the editor the rail (contents, files) is on. */
export const railSide = stored<RailSide>(KEYS.railSide, "left", parseRailSide, (side) => side)

/** Reads every remembered choice, once. */
export function startPanePrefs(): Promise<void> {
  return Promise.all([previewZoom.load(), previewFollow.load(), railFolded.load(), railTab.load(), railWidth.load(), railSide.load()]).then(() => undefined)
}
