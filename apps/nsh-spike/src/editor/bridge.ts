// The pane's view of one block editor (`src/pane/editor-bridge.ts`): what the
// preview and the rail ask of it (blocks, caret, block places) and what they
// make it do (reveal a block, take the focus, take another pane's edit).
//
// The editor scrolls itself and NSH's RichEditor reports no scroll offset and
// takes no scroll command, so `scroll()` reports offset 0 and `scrollTo` does
// nothing; `onScroll` is heard when the viewport or the content changes size.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { chain, scrollIntoView, setTextSelection, type RichDecoration, type RichEditorSession, type RichNodeJSON } from "nsh/base"
import { DURATION, REVEAL_FADE } from "../ui/motion"
import type { BlockPlace, CaretLocation, EditorBridge, EditorScroll, Stop } from "../pane/editor-bridge"
import { blockAt, nodeSize, rangeAt, topBlocks } from "./blocks"

/** The editor's box, as its view measures it. */
export interface EditorBox {
  /** The viewport's height, in points. */
  viewport(): number
  /** The laid-out document's height, in points. */
  content(): number
  /** Heard when either changes. */
  onResize(listener: () => void): Stop
}

/** A box's measure, `content` and `viewport` set by the view's layout events. */
export function measuredBox(): EditorBox & { setViewport(height: number): void; setContent(height: number): void } {
  let viewport = 0
  let content = 0
  const listeners = new Set<() => void>()
  const changed = () => listeners.forEach((listener) => listener())
  return {
    viewport: () => viewport,
    content: () => content,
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
  }
}

/** Typst markup that the editor shows as structure, not text: heading and list markers, emphasis, math delimiters. */
const MARKUP = /^\s*(?:=+\s+|[-+]\s+|\/\s+)|[*_$`\\]/g

/** How many of the block's characters `prefix` (its Typst source before a point) covers, roughly. */
export function textLength(prefix: string): number {
  return [...prefix.replace(MARKUP, "")].length
}

/** Blocks that hold text directly, where a caret goes. */
const TEXTBLOCKS = new Set(["paragraph", "heading", "codeBlock"])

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
  const head = editor.selection.head ?? 0
  const doc = editor.getJSON()
  const block = blockAt(doc, head)
  if (!block) return null
  const at = editor.resolve(head) as { start: number }
  return { path: block.path, text: editor.textBetween(at.start, head) }
}

/** The top-level blocks and their boxes in the editor's content. */
export function blockPlaces(editor: RichEditorSession): BlockPlace[] {
  const places: BlockPlace[] = []
  for (const block of topBlocks(editor.getJSON())) {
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
 * where the new document still has room for it.
 */
export function replaceBlocks(editor: RichEditorSession, blocks: string): void {
  const { anchor = 0, head = 0 } = editor.selection
  editor.setContent(JSON.parse(blocks) as RichNodeJSON, "json")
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

/** The bridge for `editor`, measured by `box`. `dispose` stops its listeners. */
export function createEditorBridge(editor: RichEditorSession, box: EditorBox): EditorBridge & { dispose(): void } {
  const stops: Stop[] = []
  const listen = (stop: () => unknown): Stop => {
    const once = () => void stop()
    stops.push(once)
    return once
  }
  return {
    blocks: () => JSON.stringify(editor.getJSON()),
    caret: () => caretLocation(editor),
    onChange: (listener) => listen(onDocChange(editor, () => listener())),
    onCaretMove: (listener) =>
      listen(
        editor.on("transaction", (event) => {
          if (!(event as { docChanged: boolean }).docChanged) listener()
        }),
      ),
    revealBlock: (path, prefix) => Promise.resolve(revealPath(editor, path, prefix)),
    scroll: (): EditorScroll => ({ offset: 0, viewport: box.viewport(), content: box.content() }),
    onScroll: (listener) => listen(box.onResize(listener)),
    places: () => Promise.resolve(blockPlaces(editor)),
    focus: () => editor.focus(),
    scrollTo: () => {},
    setBlocks: (blocks) => replaceBlocks(editor, blocks),
    dispose: () => stops.splice(0).forEach((stop) => stop()),
  }
}
