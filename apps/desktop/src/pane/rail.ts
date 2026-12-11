// What a pane's document rail knows: the headings of the editor's document
// (kept current as it changes) and which one the reader is at (as the editor
// scrolls), from the editor's bridge. The rail component draws it.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { shallowRef } from "nsh-vue"
import type { EditorBridge, Stop } from "./editor-bridge"
import { activeHeading } from "./headingSpy"
import { entryKey, outlineOf, sameOutline, type OutlineEntry } from "./outline"

/** How long the document rests before its headings are read again. */
export const OUTLINE_DELAY = 200
/** How long the editor's scrolling rests before the current heading is found. */
export const SPY_DELAY = 50
/** After choosing a heading its own scroll isn't the reader's: it stays current this long. */
export const PIN_HOLD = 900

export type Rail = ReturnType<typeof createRail>

/**
 * `hidden` says when the editor is hidden under the Typst source: it stays
 * mounted there, and its scrolls and places aren't the reader's.
 */
export function createRail(options: { now?: () => number; hidden?: () => boolean } = {}) {
  const now = options.now ?? (() => Date.now())
  /** The headings, numbered where the host knows how Typst did. */
  const outline = shallowRef<readonly OutlineEntry[]>([])
  const seen = shallowRef<string | null>(null)
  const pinned = shallowRef<string | null>(null)
  let pinnedAt = 0
  let bridge: EditorBridge | null = null
  let stops: Stop[] = []
  let outlineTimer: ReturnType<typeof setTimeout> | undefined
  let spyTimer: ReturnType<typeof setTimeout> | undefined

  /** The heading shown as current: the chosen one while it is still listed, else the one the reader is at. */
  const current = (): string | null => {
    const key = pinned.value
    return key !== null && outline.value.some((entry) => entryKey(entry) === key) ? key : seen.value
  }

  function readOutline() {
    if (!bridge) return
    const next = outlineOf(bridge.blocks())
    if (!sameOutline(next, outline.value)) outline.value = next
    void spy()
  }

  async function spy() {
    const at = bridge
    if (!at || options.hidden?.()) return
    const places = await at.places()
    if (at !== bridge) return
    seen.value = activeHeading(outline.value, places, at.scroll())
  }

  function onScroll() {
    // Scrolling on their own: the reader's heading is the one that shows.
    if (pinned.value !== null && now() - pinnedAt > PIN_HOLD) pinned.value = null
    clearTimeout(spyTimer)
    spyTimer = setTimeout(() => void spy(), SPY_DELAY)
  }

  function onChange() {
    clearTimeout(outlineTimer)
    outlineTimer = setTimeout(readOutline, OUTLINE_DELAY)
  }

  /** Makes `key` the current heading until the reader scrolls on their own. */
  function pin(key: string) {
    pinned.value = key
    pinnedAt = now()
  }

  /** Selects the block of heading `entry` in the editor and keeps it current. */
  async function jump(entry: OutlineEntry): Promise<void> {
    if (!bridge) return
    pin(entryKey(entry))
    await bridge.revealBlock(entry.path)
  }

  return {
    outline,
    /** The key (`entryKey`) of the current heading. */
    active: current,
    /** Follows `next` (the pane's editor), or nothing. */
    attach(next: EditorBridge | null) {
      for (const stop of stops) stop()
      stops = []
      bridge = next
      if (!next) {
        outline.value = []
        seen.value = null
        return
      }
      stops = [next.onScroll(onScroll), next.onChange(onChange)]
      readOutline()
    },
    pin,
    jump,
    /** Reads the headings now (the test's and the first paint's). */
    refresh: readOutline,
    dispose() {
      for (const stop of stops) stop()
      stops = []
      clearTimeout(outlineTimer)
      clearTimeout(spyTimer)
    },
  }
}

/**
 * Whether the rail shows folded: the remembered choice (`null` until chosen:
 * open), or folded beside a narrow editor side unless it was opened there.
 */
export function shownFolded(remembered: boolean | null, narrow: boolean, openWhileNarrow: boolean): boolean {
  return (remembered ?? false) || (narrow && !openWhileNarrow)
}

/** Beside an editor side narrower than this (two panes, a narrow window) the rail is shown folded, so the text keeps room. */
export const NARROW_SIDE = 520

const openedNarrow = shallowRef<Readonly<Partial<Record<string, boolean>>>>({})

/**
 * Whether the rail of pane `key` was opened by hand beside a narrow editor
 * side. Kept here, not in the component: the pane's parts are made again when
 * the focus moves, and the rail would fold back under the reader's hand.
 */
export const openedWhileNarrow = (key: string): boolean => openedNarrow.value[key] ?? false

export function setOpenedWhileNarrow(key: string, open: boolean): void {
  if (openedWhileNarrow(key) !== open) openedNarrow.value = { ...openedNarrow.value, [key]: open }
}

// ---- "Files…" ---------------------------------------------------------------

/** What the Files… command asked of a pane: the page whose Files tab to show, and a count that tells new asks apart. */
export interface FilesAsk {
  page: string
  seq: number
}

const asked = shallowRef<Readonly<Partial<Record<string, FilesAsk>>>>({})
const taken: Record<string, number> = {}

/**
 * Asks pane `key`'s rail to open on Files for page `page`: the tab shows even
 * when the page has no files (a rail hides a tab with nothing in it, but
 * Add files… must be reachable), for as long as that page is shown there.
 */
export function askForFiles(key: string, page: string): void {
  asked.value = { ...asked.value, [key]: { page, seq: (asked.value[key]?.seq ?? 0) + 1 } }
}

/** The ask pane `key` has now (reactive). */
export const filesAskOf = (key: string): FilesAsk | undefined => asked.value[key]

/**
 * The ask the rail has not acted on yet, once: a rail made again (the
 * pane's parts are, when the focus moves) must not open itself again.
 */
export function takeFilesAsk(key: string): FilesAsk | null {
  const ask = asked.value[key]
  if (!ask || (taken[key] ?? 0) >= ask.seq) return null
  taken[key] = ask.seq
  return ask
}
