// Which page each pane shows, and the engine the second pane compiles in. The
// layout (`shell/layout.ts`) says how many panes there are and which has the
// focus; this says what is in them: the workspace's page ids, remembered
// across launches, and open-to-side, which shows a page in the other pane.
//
// Each pane compiles on an engine of its own (`allocateEngineId`), so two
// panes showing one page don't share a main file; pane `a`'s engine is the
// one the workspace opened its page in (`PAGE_ENGINE`, or the file's).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { Storage } from "nsh"
import { shallowRef } from "nsh-vue"
import { allocateEngineId, closeEngine, type EngineId } from "../native/engine"
import { isNotNative } from "../native/not-native"
import { focusPane, layout, setSplit, type PaneKey } from "../shell/layout"

export const PANES_KEY = "mycel:nsh-panes"

/** The page (by id) each pane shows; `null` for a pane with none. */
export type PanePages = Readonly<Record<PaneKey, string | null>>

/** A stored `PanePages`, anything unreadable put back to nothing shown. */
export function parsePanePages(raw: string | null): PanePages {
  let value: Record<string, unknown> = {}
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (parsed && typeof parsed === "object") value = parsed as Record<string, unknown>
  } catch {
    // Unreadable: nothing shown.
  }
  const page = (key: string) => (typeof value[key] === "string" && value[key] ? (value[key] as string) : null)
  return { a: page("a"), b: page("b") }
}

const pages = shallowRef<PanePages>({ a: null, b: null })
let reading: Promise<void> | undefined

/** Reads the pages the last launch left in the panes, once: every caller waits for that one read. */
export function startPanes(): Promise<void> {
  reading ??= (async () => {
    let raw: string | null = null
    try {
      raw = await Storage.getItem(PANES_KEY)
    } catch {
      // No storage: nothing remembered.
    }
    pages.value = parsePanePages(raw)
  })()
  return reading
}

/** The page pane `key` shows (reactive). */
export const pageIn = (key: PaneKey): string | null => pages.value[key]

/** Shows page `id` in pane `key` (`null`: nothing), remembered. */
export function showPage(key: PaneKey, id: string | null): void {
  if (pages.value[key] === id) return
  pages.value = { ...pages.value, [key]: id }
  Storage.setItem(PANES_KEY, JSON.stringify(pages.value)).catch((error: unknown) => console.warn("couldn't remember the panes:", error))
}

/** The pane that isn't `key`. */
export const otherPane = (key: PaneKey): PaneKey => (key === "a" ? "b" : "a")

/**
 * Shows `id` (the focused pane's page without one) in the other pane, and
 * gives it the focus: opening the second pane if it wasn't there.
 */
export function openToSide(id?: string | null): void {
  const from = layout.value.focused
  const page = id ?? pageIn(from)
  if (page === null) return
  const side = otherPane(from)
  showPage(side, page)
  if (layout.value.split) focusPane(side)
  else setSplit(true)
}

// ---- Engines ----------------------------------------------------------------

let second: EngineId | null = null

/** The engine the second pane compiles in: its own, made when first asked for. */
export function secondPaneEngine(): EngineId {
  second ??= allocateEngineId()
  return second
}

/** Closes the second pane: its page is let go and its engine freed. The first pane stays. */
export function closeSecondPane(): void {
  const engine = second
  second = null
  showPage("b", null)
  setSplit(false)
  if (engine !== null) {
    closeEngine(engine).catch((error: unknown) => {
      // Rust frees engines once it can; until then the engine stays, unused.
      if (!isNotNative(error)) console.warn("couldn't free the engine:", error)
    })
  }
}

/**
 * Closes pane `key`. The second pane just goes; closing the first keeps the
 * second's page, which moves into the first pane (the pages lane opens it
 * there: it follows `pageIn("a")`).
 */
export function closePane(key: PaneKey): void {
  if (!layout.value.split) return
  if (key === "a") showPage("a", pageIn("b"))
  closeSecondPane()
}
