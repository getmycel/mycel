// Fakes for the preview's tests: an engine port that answers from what the
// test says, and an editor bridge that records what the preview asks of it.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { EditorBridge, EditorScroll, BlockPlace, CaretLocation } from "../pane/editor-bridge"
import type { BlockSpan, CompileDetails, Compiled, EnginePort, Jump, PagePoint, Serialized } from "./port"

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export const details = (over: Partial<CompileDetails> = {}): CompileDetails => ({
  pageSizes: [{ width: 595, height: 842 }],
  pageKeys: ["k"],
  filesRead: [],
  includes: [],
  unresolved: [],
  millis: 1,
  ...over,
})

/** A port that compiles to `page:<source>@<width>` and logs its calls. */
export function fakePort(over: Partial<EnginePort> = {}) {
  const calls: string[] = []
  const port: EnginePort = {
    async compile(id, source, width): Promise<Compiled> {
      calls.push(`compile ${id} ${source} ${width}`)
      return { ok: true, pages: [`page:${source}@${width}`], problems: [], blocked: [] }
    },
    async details() {
      return details()
    },
    async jumpFromClick(): Promise<Jump | null> {
      return null
    },
    async regions() {
      return []
    },
    async jumpFromCursor(): Promise<PagePoint[]> {
      return []
    },
    async serialize(): Promise<Serialized | null> {
      return null
    },
    ...over,
  }
  return { port, calls }
}

/** An editor that logs what it is asked and lets a test move its scroll and caret. */
export function fakeBridge(over: Partial<EditorBridge> = {}) {
  const log: string[] = []
  const listeners = { scroll: new Set<() => void>(), caret: new Set<() => void>(), change: new Set<() => void>() }
  const state = {
    blocks: "{}",
    caret: { path: [0], text: "" } as CaretLocation | null,
    scroll: { offset: 0, viewport: 400, content: 2000 } as EditorScroll,
    places: [] as BlockPlace[],
    found: true,
  }
  const subscribe = (set: Set<() => void>) => (listener: () => void) => {
    set.add(listener)
    return () => set.delete(listener)
  }
  const bridge: EditorBridge = {
    blocks: () => state.blocks,
    caret: () => state.caret,
    onChange: subscribe(listeners.change),
    onCaretMove: subscribe(listeners.caret),
    async revealBlock(path, prefix) {
      log.push(`reveal ${path.join(".")}${prefix === undefined ? "" : ` ${JSON.stringify(prefix)}`}`)
      return state.found
    },
    scroll: () => state.scroll,
    onScroll: subscribe(listeners.scroll),
    async places() {
      return state.places
    },
    scrollTo(offset) {
      log.push(`scrollTo ${offset}`)
    },
    focus() {
      log.push("focus")
    },
    ...over,
  }
  const fire = (set: Set<() => void>) => set.forEach((listener) => listener())
  return {
    bridge,
    log,
    state,
    scrolled: () => fire(listeners.scroll),
    caretMoved: () => fire(listeners.caret),
    changed: () => fire(listeners.change),
    listening: () => listeners.scroll.size + listeners.caret.size + listeners.change.size,
  }
}

/** Spans for a serialized document: `[start, end)` per block path. */
export const serialized = (source: string, spans: [number[], number, number][]): Serialized => ({
  source,
  spans: spans.map(([path, start, end]): BlockSpan => ({ path, id: null, start, end })),
})
