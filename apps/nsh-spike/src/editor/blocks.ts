// Whole blocks of the editor's document, found and changed by position, as
// `core/packages/editor/src/block-actions.ts` does for Tiptap: the block
// under a position (a list item counts as a block of its own, anything else
// is the top-level block: a quote or a table as a whole), and the
// transactions that delete, duplicate or insert next to it.
//
// Positions count as ProseMirror's (a text its UTF-16 units, a leaf one, a
// node with content its two boundaries), worked out from the document's
// JSON, so these run on `editor.getJSON()` without the editor.
import type { RichNodeJSON, RichTransactionJSON } from "nsh/base"
import { replaceStep } from "./typing"

/** Node types without content (atoms and leaves): one position each. */
const LEAVES = new Set([
  "horizontalRule", "image", "mathBlock", "mathInline", "rawTypst", "rawInline", "functionCall", "hardBreak",
])

/** List items: a block of their own. */
const ITEMS = new Set(["listItem", "taskItem"])

/** How many positions `node` takes. */
export function nodeSize(node: RichNodeJSON): number {
  if (node.type === "text") return node.text?.length ?? 0
  if (LEAVES.has(node.type)) return 1
  return 2 + (node.content ?? []).reduce((size, child) => size + nodeSize(child), 0)
}

/** A block of the document and where it is. */
export interface BlockRange {
  from: number
  to: number
  node: RichNodeJSON
  /** The child indexes from the document down to it. */
  path: number[]
}

/** The document's top-level blocks with their ranges. */
export function topBlocks(doc: RichNodeJSON): BlockRange[] {
  let at = 0
  return (doc.content ?? []).map((node, index) => {
    const from = at
    at += nodeSize(node)
    return { from, to: at, node, path: [index] }
  })
}

/** The top-level block at `pos` (between blocks, the one after; past the end, the last). */
export function topBlockAt(doc: RichNodeJSON, pos: number): BlockRange | undefined {
  const blocks = topBlocks(doc)
  return blocks.find((block) => pos >= block.from && pos < block.to) ?? blocks[blocks.length - 1]
}

/** The innermost list item around `pos`, else the top-level block at `pos`. */
export function blockAt(doc: RichNodeJSON, pos: number): BlockRange | undefined {
  const top = topBlockAt(doc, pos)
  if (!top) return undefined
  let found: BlockRange = top
  let current: BlockRange = top
  // Down through the nodes holding `pos`, remembering the last list item.
  for (;;) {
    let at = current.from + 1
    const children = LEAVES.has(current.node.type) ? [] : (current.node.content ?? [])
    const index = children.findIndex((child) => {
      const size = nodeSize(child)
      const holds = pos >= at && pos < at + size
      if (!holds) at += size
      return holds
    })
    const child = children[index]
    if (index < 0 || !child || child.type === "text") return found
    current = { from: at, to: at + nodeSize(child), node: child, path: [...current.path, index] }
    if (ITEMS.has(child.type)) found = current
  }
}

/** The node at child indexes `path` from the document, with its range. */
export function rangeAt(doc: RichNodeJSON, path: readonly number[]): BlockRange | undefined {
  let node = doc
  let from = -1
  for (const index of path) {
    const children = node.content ?? []
    if (index >= children.length) return undefined
    from += 1 + children.slice(0, index).reduce((size, child) => size + nodeSize(child), 0)
    node = children[index]!
  }
  return { from, to: from + nodeSize(node), node, path: [...path] }
}

/** A copy of `node` for a duplicate: block ids are unique, so the copy has none. */
function withoutIds(node: RichNodeJSON): RichNodeJSON {
  const attrs = node.attrs && "id" in node.attrs ? { ...node.attrs, id: null } : node.attrs
  return {
    ...node,
    ...(attrs ? { attrs } : {}),
    ...(node.content ? { content: node.content.map(withoutIds) } : {}),
  }
}

/** Removes the block at `pos` (`blockAt`); a list left empty goes with its last item. */
export function deleteBlock(doc: RichNodeJSON, pos: number): RichTransactionJSON | undefined {
  let block = blockAt(doc, pos)
  if (!block) return undefined
  // An item alone in its list takes the list along (and an item holding only that list, up the tree).
  while (block.path.length > 1) {
    const parent = rangeAt(doc, block.path.slice(0, -1))
    if (!parent || (parent.node.content?.length ?? 0) > 1) break
    block = parent
  }
  // The document keeps one block: the last one goes as an empty paragraph.
  if (block.path.length === 1 && (doc.content?.length ?? 0) <= 1) {
    return {
      steps: [replaceStep(block.from, block.to, [{ type: "paragraph" }])],
      selection: { type: "text", anchor: 1, head: 1 },
    }
  }
  return { steps: [replaceStep(block.from, block.to, [])] }
}

/** Inserts a copy of the block at `pos` right after it, the caret at its start. */
export function duplicateBlock(doc: RichNodeJSON, pos: number): RichTransactionJSON | undefined {
  const block = blockAt(doc, pos)
  if (!block) return undefined
  const copy = withoutIds(block.node)
  return {
    steps: [replaceStep(block.to, block.to, [copy])],
    selection: LEAVES.has(copy.type)
      ? { type: "node", anchor: block.to, head: block.to }
      : { type: "text", anchor: block.to + 1, head: block.to + 1 },
  }
}

/**
 * Adds a paragraph holding `/` after the top-level block at `pos`, the caret
 * after it, which opens the block menu right there (main's `insertBlockBelow`).
 */
export function insertBlockBelow(doc: RichNodeJSON, pos: number): RichTransactionJSON | undefined {
  const block = topBlockAt(doc, pos)
  if (!block) return undefined
  return {
    steps: [replaceStep(block.to, block.to, [{ type: "paragraph", content: [{ type: "text", text: "/" }] }])],
    selection: { type: "text", anchor: block.to + 2, head: block.to + 2 },
  }
}
