// Where an editor's selection is, for every kind of selection. A selected
// block (`{ type: "node", anchor }`) has no head and a select-all has
// neither end, so reading a missing end as 0 put a selected block's caret,
// its block menu and its handle at the document's start.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichNodeJSON, RichSelectionJSON } from "nsh/base"
import { nodeSize } from "./blocks"

/** The editor calls this needs. */
export interface SelectionSource {
  selection: RichSelectionJSON
  nodeAt(pos: number): RichNodeJSON | null | undefined
  getJSON(): RichNodeJSON
}

/** A selection's range and the end the caret is at. */
export interface SelectionRange {
  from: number
  to: number
  /** The moving end; a selected block's start. */
  head: number
}

/** Where `editor`'s selection is: a selected block spans that block, a select-all the whole document. */
export function selectionRange(editor: SelectionSource): SelectionRange {
  const { type, anchor, head } = editor.selection
  if (type === "all") {
    const doc = editor.getJSON()
    const end = Math.max(0, nodeSize(doc) - 2)
    return { from: 0, to: end, head: end }
  }
  if (type === "node" && anchor !== undefined && anchor !== null) {
    const node = editor.nodeAt(anchor)
    return { from: anchor, to: node ? anchor + nodeSize(node) : anchor, head: anchor }
  }
  const fixed = anchor ?? head ?? 0
  const moving = head ?? fixed
  return { from: Math.min(fixed, moving), to: Math.max(fixed, moving), head: moving }
}
