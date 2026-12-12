// The pane's view of one block editor (`src/pane/editor-bridge.ts`): what the
// preview and the rail ask of it (blocks, caret, block places) and what they
// make it do (reveal a block, take the focus, take another pane's edit).
//
// The editor scrolls itself. The view (`Editor.vue`) gives the bridge its
// scroll through the box: the offset NSH's RichEditor reports each time it
// moves (`onScroll`; until the first report, measured from where the first
// block lies on the page against where it lies in the content), and a scroll
// by revealing a marker placed in the content. The bridge's `onScroll` is
// heard when the offset, the viewport or the content changes.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { chain, scrollIntoView, setTextSelection, type RichDecoration, type RichEditorSession, type RichNodeJSON } from "nsh/base"
import { DURATION, REVEAL_FADE } from "../ui/motion"
import type { BlockPlace, CaretLocation, EditorBridge, EditorScroll, Stop } from "../pane/editor-bridge"
import { blockAt, nodeSize, rangeAt, topBlocks, type BlockRange } from "./blocks"
import { selectionRange } from "./selection"
import { docAttrsOf, setDocAttrs } from "./frontmatter/docAttr"

/** The editor's box, as its view measures it. */
export interface EditorBox {
  /** The viewport's height, in points. */
  viewport(): number
  /** The laid-out document's height, in points. */
  content(): number
  /** How far the content is scrolled, in points (0 until the view has measured it). */
  offset(): number
  /** Scrolls the content so `offset` is at the viewport's top (as far as the content allows). */
  scrollTo(offset: number, animated: boolean): void
  /** Heard when the offset, the viewport or the content changes. */
  onResize(listener: () => void): Stop
}

/** What the view tells a box: set by its layout events and its measuring. */
export interface BoxFeed {
  setViewport(height: number): void
  setContent(height: number): void
  setOffset(offset: number): void
  /** The view's way to scroll: reveals a point `offset` into the content. */
  onScrollTo(scrollTo: (offset: number, animated: boolean) => void): void
}

/** A box's measure, set by the view's layout events and its measuring of the scroll. */
export function measuredBox(): EditorBox & BoxFeed {
  let viewport = 0
  let content = 0
  let offset = 0
  let scrollTo: (offset: number, animated: boolean) => void = () => undefined
  const listeners = new Set<() => void>()
  const changed = () => listeners.forEach((listener) => listener())
  return {
    viewport: () => viewport,
    content: () => content,
    offset: () => offset,
    scrollTo: (to, animated) => scrollTo(to, animated),
    onResize(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setViewport(height) {
      if (height === viewport) return
      viewport = height
      changed()
    },
    setContent(height) {
      if (height === content) return
      content = height
      changed()
    },
    setOffset(next) {
      if (next === offset) return
      offset = next
      changed()
    },
    onScrollTo(handler) {
      scrollTo = handler
    },
  }
}

/** Typst markup that the editor shows as structure, not text: heading and list markers, emphasis, math delimiters. */
const MARKUP = /^\s*(?:=+\s+|[-+]\s+|\/\s+)|[*_$`\\]/g

/** How many of the block's characters `prefix` (its Typst source before a point) covers, roughly. */
export function textLength(prefix: string): number {
  return [...prefix.replace(MARKUP, "")].length
}

/** Blocks that hold text directly, where a caret goes. */
const TEXTBLOCKS = new Set(["paragraph", "heading", "title", "codeBlock"])

/** The position of the first text in `node` (which starts at `from`), descending into its first children; `null` for an atom. */
export function firstTextPosition(node: RichNodeJSON, from: number): number | null {
  let pos = from + 1
  let current = node
  while (!TEXTBLOCKS.has(current.type)) {
    const first = current.content?.[0]
    if (!first) return null
    current = first
    pos += 1
  }
  return pos
}

/** The caret's block and the text before it in its textblock, or `null` without a caret's block. */
export function caretLocation(editor: RichEditorSession): CaretLocation | null {
  // A selected block has no head (`selection.ts`), and no text comes before it: resolving there gives the
  // parent's start, the document's at the top level.
  const { head } = selectionRange(editor)
  const doc = editor.getJSON()
  const block = blockAt(doc, head)
  if (!block) return null
  if (editor.selection.type === "node") return { path: block.path, text: "" }
  const at = editor.resolve(head) as { start: number }
  return { path: block.path, text: editor.textBetween(at.start, head) }
}

/** The top-level blocks and their boxes in the editor's content (`blocks`: its top-level blocks, when known). */
export function blockPlaces(editor: RichEditorSession, blocks: readonly BlockRange[] = topBlocks(editor.getJSON())): BlockPlace[] {
  const places: BlockPlace[] = []
  for (const block of blocks) {
    const rect = editor.nodeRect(block.from) as { y: number; height: number } | null
    if (rect) places.push({ path: block.path, text: "", top: rect.y, height: rect.height })
  }
  return places
}

/** The key of the revealed block's highlight. */
const REVEAL_KEY = "mycelReveal"
/** How long a revealed block stays highlighted before it fades (main's flash is 1.6 s in all). */
export const REVEAL_HOLD = 1200

/** The highlight on a revealed block `from..to`: lit, then fading. */
export function revealDecoration(from: number, to: number, fading: boolean): RichDecoration {
  const look = fading ? `bg-transparent ${REVEAL_FADE}` : "bg-primary/25"
  return { from, to, kind: "node", attrs: { class: `rounded-(--radius-sm) ${look}` } }
}

/** Highlights the block `from..to` briefly, as main's `highlightBlock` flashes it. */
function flashBlock(editor: RichEditorSession, from: number, to: number): void {
  editor.setDecorations(REVEAL_KEY, [revealDecoration(from, to, false)])
  // Decorations map through edits; the positions here are where they started.
  setTimeout(() => editor.setDecorations(REVEAL_KEY, [revealDecoration(from, to, true)]), REVEAL_HOLD)
  setTimeout(() => editor.setDecorations(REVEAL_KEY, []), REVEAL_HOLD + DURATION.slow)
}

/** Selects the block at `path` (its text after `prefix`, an atom as a whole) and scrolls to it. Whether it was there. */
export function revealPath(editor: RichEditorSession, path: readonly number[], prefix = ""): boolean {
  const block = rangeAt(editor.getJSON(), path)
  if (!block) return false
  const text = firstTextPosition(block.node, block.from)
  if (text === null) {
    editor.dispatch({ steps: [], selection: { type: "node", anchor: block.from, head: block.from } })
    editor.run(scrollIntoView())
  } else {
    const end = (editor.resolve(text) as { end: number }).end
    editor.run(chain([setTextSelection(Math.min(text + textLength(prefix), end)), scrollIntoView()]))
  }
  flashBlock(editor, block.from, block.to)
  editor.focus()
  return true
}

/**
 * Replaces the document with `blocks` from another pane, keeping the caret
 * where the new document still has room for it. Its page attributes (the
 * template) come too: `setContent` leaves them, and the other pane already
 * wrote them, so they are set without an undo step here.
 */
export function replaceBlocks(editor: RichEditorSession, blocks: string): void {
  const { anchor = 0, head = 0 } = editor.selection
  const doc = JSON.parse(blocks) as RichNodeJSON
  editor.setContent(doc, "json")
  setDocAttrs(editor, docAttrsOf(doc))
  const size = nodeSize(editor.getJSON()) - 2
  editor.run(setTextSelection(Math.min(anchor, size), Math.min(head, size)))
}

/**
 * Calls `listener` with the document's JSON each time it changes. A revision
 * also comes with a selection move alone, so the JSON is compared with the last.
 */
export function onDocChange(editor: RichEditorSession, listener: (blocks: string) => void): Stop {
  let last = JSON.stringify(editor.getJSON())
  return editor.on("revision", () => {
    const blocks = JSON.stringify(editor.getJSON())
    if (blocks === last) return
    last = blocks
    listener(blocks)
  })
}

/** Where the selection is: its type and both ends. */
function selectionKey(editor: RichEditorSession): string {
  const { type, anchor, head } = editor.selection
  return `${type}:${anchor}:${head}`
}

/** The bridge for `editor`, measured by `box`. `dispose` stops its listeners. */
export function createEditorBridge(editor: RichEditorSession, box: EditorBox): EditorBridge & { dispose(): void } {
  const stops: Stop[] = []
  const listen = (stop: () => unknown): Stop => {
    const once = () => void stop()
    stops.push(once)
    return once
  }
  /** The top-level blocks, until the document changes. */
  let blocks: BlockRange[] | null = null
  listen(
    editor.on("transaction", (event) => {
      if ((event as { docChanged: boolean }).docChanged) blocks = null
    }),
  )
  return {
    blocks: () => JSON.stringify(editor.getJSON()),
    caret: () => caretLocation(editor),
    onChange: (listener) => listen(onDocChange(editor, () => listener())),
    onCaretMove: (listener) => {
      // Setting decorations is a transaction too, with the document and the selection as they were:
      // headings get theirs as they scroll into view, and the preview mustn't run to the caret then.
      let last = selectionKey(editor)
      return listen(
        editor.on("transaction", (event) => {
          const now = selectionKey(editor)
          const moved = now !== last
          last = now
          if (moved && !(event as { docChanged: boolean }).docChanged) listener()
        }),
      )
    },
    revealBlock: (path, prefix) => Promise.resolve(revealPath(editor, path, prefix)),
    scroll: (): EditorScroll => ({ offset: box.offset(), viewport: box.viewport(), content: box.content() }),
    onScroll: (listener) => listen(box.onResize(listener)),
    // The blocks are read once a change, not once a scroll: the places are asked for each frame.
    places: () => {
      blocks ??= topBlocks(editor.getJSON())
      return Promise.resolve(blockPlaces(editor, blocks))
    },
    focus: () => editor.focus(),
    scrollTo: (offset, animated) => box.scrollTo(offset, animated ?? false),
    setBlocks: (blocks) => replaceBlocks(editor, blocks),
    dispose: () => stops.splice(0).forEach((stop) => stop()),
  }
}
