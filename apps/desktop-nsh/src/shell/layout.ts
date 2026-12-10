// The window's layout: the sidebar (shown, and how wide), one pane or two
// side by side, which of them has the focus, and each pane's view mode
// (editor only, editor and preview, preview only) with the editor's width.
// One state for the window, remembered on the device in NSH's storage, so
// the window opens as it was left. The shell draws it; commands and lanes
// change it through the functions here, never by writing it.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { Storage } from "nsh"
import { computed, shallowRef } from "nsh-vue"
import { glideNextLayout } from "../ui/motion"

export const LAYOUT_KEY = "mycel:nsh-layout"

export type ViewMode = "edit" | "split" | "preview"
export const VIEW_MODES: readonly ViewMode[] = ["edit", "split", "preview"]

/** A pane's place: the first (always shown) or the second (beside it while split). */
export type PaneKey = "a" | "b"
export const PANE_KEYS: readonly PaneKey[] = ["a", "b"]

export interface PaneLayout {
  mode: ViewMode
  /** The editor side's width in points while the pane shows both; `null`: half. */
  editorWidth: number | null
}

export interface Layout {
  sidebarOpen: boolean
  sidebarWidth: number
  /** Two panes side by side. */
  split: boolean
  /** The first pane's width in points while split; `null`: half. */
  firstPaneWidth: number | null
  /** The pane commands act on (the second only while split). */
  focused: PaneKey
  panes: Record<PaneKey, PaneLayout>
}

export const SIDEBAR_MIN = 180
// Main's range (`DesktopLayout.vue`: `useStoredWidth("mycel:sidebar-width", 256, 180, 480)`). The default stays
// 240, not main's 256: in a 1280pt window with two sides, 256 leaves the editor side at 512pt, under the
// rail's `NARROW_SIDE` (520, `pane/rail.ts`), and the rail would start folded there.
export const SIDEBAR_MAX = 480
export const SIDEBAR_DEFAULT = 240

const DEFAULT_PANE: PaneLayout = { mode: "split", editorWidth: null }

export const DEFAULT_LAYOUT: Layout = {
  sidebarOpen: true,
  sidebarWidth: SIDEBAR_DEFAULT,
  split: false,
  firstPaneWidth: null,
  focused: "a",
  panes: { a: DEFAULT_PANE, b: DEFAULT_PANE },
}

const isMode = (value: unknown): value is ViewMode => VIEW_MODES.includes(value as ViewMode)
const width = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : null
const clampSidebar = (value: number) => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, value)))

function parsePane(raw: unknown): PaneLayout {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  return { mode: isMode(value.mode) ? value.mode : DEFAULT_PANE.mode, editorWidth: width(value.editorWidth) }
}

/** A stored layout, with anything unreadable put back to the defaults. */
export function parseLayout(raw: string | null): Layout {
  let value: Record<string, unknown> = {}
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (parsed && typeof parsed === "object") value = parsed as Record<string, unknown>
  } catch {
    // Unreadable: the defaults.
  }
  const panes = value.panes && typeof value.panes === "object" ? (value.panes as Record<string, unknown>) : {}
  const split = value.split === true
  return {
    sidebarOpen: typeof value.sidebarOpen === "boolean" ? value.sidebarOpen : DEFAULT_LAYOUT.sidebarOpen,
    sidebarWidth: clampSidebar(width(value.sidebarWidth) ?? SIDEBAR_DEFAULT),
    split,
    firstPaneWidth: width(value.firstPaneWidth),
    focused: split && value.focused === "b" ? "b" : "a",
    panes: { a: parsePane(panes.a), b: parsePane(panes.b) },
  }
}

const state = shallowRef<Layout>(DEFAULT_LAYOUT)

/** The layout on screen (read-only: change it with the functions below). */
export const layout = computed(() => state.value)
/** The focused pane's view mode: what the view-mode control shows. */
export const focusedMode = computed(() => state.value.panes[state.value.focused].mode)

let loaded = false

/** Reads the stored layout once; until then the defaults show. */
export async function startLayout(): Promise<void> {
  if (loaded) return
  loaded = true
  let raw: string | null = null
  try {
    raw = await Storage.getItem(LAYOUT_KEY)
  } catch {
    // No storage (a host that grants none): the defaults, not remembered.
  }
  state.value = parseLayout(raw)
}

/** The pane a lane's slot draws in: its place and live state (read these in bindings). */
export interface PaneContext {
  readonly key: PaneKey
  /** 0 for the first pane, 1 for the second. */
  readonly index: number
  readonly mode: ViewMode
  /** Commands act on this pane. */
  readonly focused: boolean
  /** Two panes are shown. */
  readonly split: boolean
}

/** One stable context per pane: its getters stay current, so slot content never needs re-creating. */
export function paneContext(key: PaneKey): PaneContext {
  return {
    key,
    index: PANE_KEYS.indexOf(key),
    get mode() {
      return state.value.panes[key].mode
    },
    get focused() {
      return state.value.focused === key
    },
    get split() {
      return state.value.split
    },
  }
}

function save(next: Layout) {
  state.value = next
  Storage.setItem(LAYOUT_KEY, JSON.stringify(next)).catch((error: unknown) => {
    // The layout still applies; it is only not remembered.
    console.warn("couldn't save the layout:", error)
  })
}

/** A change the user asked for that moves panels: it glides (unless motion is reduced). */
function move(next: Layout) {
  glideNextLayout()
  save(next)
}

export function setSidebarOpen(open: boolean): void {
  if (open !== state.value.sidebarOpen) move({ ...state.value, sidebarOpen: open })
}

export const toggleSidebar = (): void => setSidebarOpen(!state.value.sidebarOpen)

/** The sidebar's width after a drag (kept within its range). */
export function setSidebarWidth(next: number): void {
  const clamped = clampSidebar(next)
  if (clamped !== state.value.sidebarWidth) save({ ...state.value, sidebarWidth: clamped })
}

/** Shows or hides the second pane; showing it focuses it, hiding it focuses the first. */
export function setSplit(split: boolean): void {
  if (split === state.value.split) return
  move({ ...state.value, split, focused: split ? "b" : "a" })
}

export const toggleSplit = (): void => setSplit(!state.value.split)

export function setFirstPaneWidth(next: number): void {
  save({ ...state.value, firstPaneWidth: width(next) })
}

/** Gives `pane` the focus (the second only while split). */
export function focusPane(pane: PaneKey): void {
  const next: PaneKey = pane === "b" && state.value.split ? "b" : "a"
  if (next !== state.value.focused) save({ ...state.value, focused: next })
}

/** Sets `pane`'s view mode (the focused pane's without one). */
export function setViewMode(mode: ViewMode, pane: PaneKey = state.value.focused): void {
  const current = state.value.panes[pane]
  if (current.mode === mode) return
  move({ ...state.value, panes: { ...state.value.panes, [pane]: { ...current, mode } } })
}

export function setEditorWidth(pane: PaneKey, next: number): void {
  const current = state.value.panes[pane]
  save({ ...state.value, panes: { ...state.value.panes, [pane]: { ...current, editorWidth: width(next) } } })
}

// ---------------------------------------------------------------------------
// A narrow window
// ---------------------------------------------------------------------------

/** Below this window width (main's shell breakpoint, 50rem) two panes don't fit: only the focused one shows. */
export const NARROW_WINDOW = 800

const windowWidth = shallowRef(0)

/** The window's width as laid out, in points (the shell reports it). */
export function reportWindowWidth(width: number): void {
  if (windowWidth.value !== width) windowWidth.value = width
}

/** Whether the window is too narrow for two panes beside each other (reactive). */
export const narrowWindow = computed(() => windowWidth.value > 0 && windowWidth.value < NARROW_WINDOW)

/** Whether pane `key` is drawn: with two panes in a narrow window, only the focused one is. */
export function paneShown(key: PaneKey): boolean {
  const s = state.value
  if (key === "b") return s.split && !(narrowWindow.value && s.focused === "a")
  return !(s.split && narrowWindow.value && s.focused === "b")
}
