// Typed Typst code, as `core/packages/editor/src/typst-code.ts`: a paragraph
// holding a complete call such as `#image("a.png")`, `#line()` or
// `#align(center)[hi]` is imported into blocks when the caret leaves it
// (Enter, arrows, a click elsewhere). Until then it stays editable text, so a
// call's `[body]` can still be typed after its `(args)`.
//
// The conversion is its own undo step: one undo brings the text back, and
// that exact text is then left alone. Editing it makes it eligible again.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichEditorSession, RichNodeJSON, RichTransactionJSON } from "nsh/base"
import { Typst } from "mycel-native"
import { nodeSize } from "./blocks"
import { replaceStep } from "./typing"

/**
 * Whether `text` holds a Typst call (`#name(` or `#name[`, `#a.b(` too) and
 * every bracket it opens is closed. Quotes count only inside `(…)`, where
 * they start Typst strings; in prose and `[…]` bodies they are text. Main's.
 */
export function typedCall(text: string): boolean {
  const call = /(?:^|[\s([])#[\p{L}_][\p{L}\p{N}_-]*(?:\.[\p{L}_][\p{L}\p{N}_-]*)*[([]/u.exec(text)
  if (!call) return false
  const closing: Record<string, string> = { "(": ")", "[": "]", "{": "}" }
  const stack: string[] = []
  let string = false
  for (let i = call.index; i < text.length; i++) {
    const c = text[i] ?? ""
    if (c === "\\") {
      i++
      continue
    }
    if (string) {
      if (c === '"') string = false
      continue
    }
    const top = stack.at(-1)
    if (c === '"' && (top === "(" || top === "{")) string = true
    else if (c in closing) stack.push(c)
    else if (c === ")" || c === "]" || c === "}") {
      if (!top || closing[top] !== c) return false
      stack.pop()
    }
  }
  return !stack.length && !string
}

/** The text of a paragraph made of plain text only (no atoms, no inline code), else `undefined`. */
export function plainParagraphText(node: RichNodeJSON | null | undefined): string | undefined {
  if (!node || node.type !== "paragraph" || !node.content?.length) return undefined
  const plain = node.content.every((child) => child.type === "text" && !(child.marks ?? []).some((m) => m.type === "code"))
  return plain ? node.content.map((child) => child.text ?? "").join("") : undefined
}

/** Containers whose children may be any blocks. */
const BLOCK_PARENTS = new Set(["doc", "blockquote", "functionBlock"])

/**
 * The transaction replacing `paragraph` (at `pos`, the `index`th child of a
 * `parent`) with `blocks`, or `null` when the import made no difference or
 * the blocks can't go there: a list item starts with a paragraph, a table
 * cell holds paragraphs only.
 */
export function codeConversion(
  paragraph: RichNodeJSON,
  pos: number,
  parent: string,
  index: number,
  blocks: readonly RichNodeJSON[],
): RichTransactionJSON | null {
  if (!blocks.length) return null
  if (blocks.length === 1 && JSON.stringify(blocks[0]) === JSON.stringify(paragraph)) return null
  const fits = BLOCK_PARENTS.has(parent) || ((parent === "listItem" || parent === "taskItem") && index > 0)
  if (!fits) return null
  return { steps: [replaceStep(pos, pos + nodeSize(paragraph), blocks)], meta: { "closeHistory$": true } }
}

/** The paragraph holding the caret: where it starts, or `null` when the caret isn't in one. */
function caretParagraph(editor: RichEditorSession): number | null {
  const { head, anchor, type } = editor.selection
  if (type !== "text" || head === undefined || head !== anchor) return null
  const at = editor.resolve(head) as { parent?: string; start?: number }
  return at.parent === "paragraph" && typeof at.start === "number" ? at.start - 1 : null
}

/** Changes that may move what lies before the caret: an undo, a paste, a drop, another pane's edit. */
function fromElsewhere(origin: string | undefined): boolean {
  return origin === "history" || origin === "paste" || origin === "drop" || (origin ?? "").startsWith("remote:")
}

/**
 * Converts typed calls into blocks when the caret leaves their paragraph.
 * Returns the function that stops it.
 */
export function watchTypedCode(editor: RichEditorSession): () => void {
  /** Texts converted before: after an undo they come back and are left alone. */
  const converted = new Set<string>()
  /** The caret's paragraph and its text, as the last change left them. */
  let at = caretParagraph(editor)
  let atText = at === null ? undefined : plainParagraphText(editor.nodeAt(at))

  function convert(pos: number, text: string) {
    const node = editor.nodeAt(pos)
    // Still the paragraph the caret left (the app's own changes come as `api` too).
    if (!node || plainParagraphText(node) !== text || !typedCall(text) || converted.has(text)) return
    const where = editor.resolve(pos) as { parent?: string; index?: number }
    if (typeof where.parent !== "string" || typeof where.index !== "number") return
    let blocks: RichNodeJSON[]
    try {
      blocks = (JSON.parse(Typst.toBlocks(text)) as { content?: RichNodeJSON[] }).content ?? []
    } catch (error) {
      console.warn("a typed call didn't import", error)
      return
    }
    const tr = codeConversion(node, pos, where.parent, where.index, blocks)
    if (!tr) return
    converted.add(text)
    editor.dispatch(tr)
    // Ends the step, so typing right after isn't undone with it.
    editor.dispatch({ steps: [], meta: { "closeHistory$": true } })
  }

  return editor.on("transaction", (event) => {
    const { origin, docChanged } = event as { origin?: string; docChanged?: boolean }
    const left = at
    const leftText = atText
    at = caretParagraph(editor)
    atText = at === null ? undefined : plainParagraphText(editor.nodeAt(at))
    if (docChanged && fromElsewhere(origin)) return
    if (left === null || leftText === undefined || left === at || !editor.isEditable) return
    convert(left, leftText)
  })
}
