// What the preview and the rail need of a pane's block editor, as one typed
// interface. The editor lane (`src/editor/`, lane B) registers one per pane
// when its editor is made and removes it when the editor goes; until then
// nothing is registered and everything that asks gets `null` or does nothing
// (a click in the preview finds no block to select, the contents list has no
// scroll to follow).
//
// Blocks are addressed by their path (child indices from the document's root:
// `BlockSpan.path` of `engine.serialize`, `OutlineEntry.path`), as the web
// app's `revealBlock` / `caretLocation` do.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { shallowRef } from "nsh-vue"
import type { PaneKey } from "../shell/layout"

/** Stops a listener. */
export type Stop = () => void

/** Where the caret is: the block it is in (by path) and that textblock's text before it. */
export interface CaretLocation {
  path: number[]
  text: string
}

/** The editor's scroll position, in points of its content. */
export interface EditorScroll {
  /** How far the content is scrolled. */
  offset: number
  /** The viewport's height. */
  viewport: number
  /** The content's height. */
  content: number
}

/** A top-level block as the editor lays it out. */
export interface BlockPlace {
  path: number[]
  /** The textblock's text before its start (empty), for the engine's lookups. */
  text: string
  /** Where it starts, in points from the top of the editor's content. */
  top: number
  /** Its height. */
  height: number
}

export interface EditorBridge {
  /** The editor's document as the JSON `Editor.vue` emits. */
  blocks(): string
  /** The caret, or `null` without a selection. */
  caret(): CaretLocation | null
  /** The document changed (an edit, or `setBlocks`). */
  onChange(listener: () => void): Stop
  /** The selection moved without the document changing (a click, arrow keys); edits are not reported. */
  onCaretMove(listener: () => void): Stop
  /**
   * Selects the block at `path`, scrolls it to the middle and highlights it
   * briefly (`revealBlock` + `highlightBlock`). `prefix` is the source before
   * the clicked point in the block, for placing the caret in its text.
   * Resolves whether the block was found.
   */
  revealBlock(path: readonly number[], prefix?: string): Promise<boolean>
  /** The editor's scroll position. */
  scroll(): EditorScroll
  /** Heard on every scroll of the editor, and when its content or viewport changes size. */
  onScroll(listener: () => void): Stop
  /** The top-level blocks and where they are (headings included), for scroll following and the heading spy. */
  places(): Promise<BlockPlace[]>
  /** Gives the editor the keyboard focus (a pane title was pressed). */
  focus(): void
  /** Scrolls the editor to `offset` points of its content. */
  scrollTo(offset: number, animated?: boolean): void
  /**
   * Replaces the document with `blocks` without losing the caret where it can
   * be kept: a change made in another pane showing the same page. Optional:
   * an editor that can't do it leaves the other pane stale until reopened.
   */
  setBlocks?(blocks: string): void
}

const bridges = shallowRef<Readonly<Partial<Record<PaneKey, EditorBridge>>>>({})

/** Registers `bridge` as pane `key`'s editor; returns the function that removes it (only while it is still the one in place). */
export function registerEditorBridge(key: PaneKey, bridge: EditorBridge): Stop {
  bridges.value = { ...bridges.value, [key]: bridge }
  return () => {
    if (bridges.value[key] !== bridge) return
    const { [key]: _gone, ...rest } = bridges.value
    bridges.value = rest
  }
}

/** Pane `key`'s editor, `null` while it has none (reactive). */
export const editorBridge = (key: PaneKey): EditorBridge | null => bridges.value[key] ?? null
