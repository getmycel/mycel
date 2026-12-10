// Typst-flavoured typing shortcuts, as `core/packages/editor/src/schema.ts`
// gives Tiptap: `= ` headings, `+ ` numbered lists, `*bold*`, `_emphasis_`,
// `$x$` inline math, `$$ ` display math and `---` dividers, and typed inline
// calls (`style-marks.ts: InlineCalls`): a styling call such as
// `#text(purple)[hi]` becomes marked text, another one a `rawInline` atom.
//
// The ones NSH's input rules express are native rules (`typstInputRules`):
// they run in Rust as the key goes in. NSH's rules can't insert an atom
// (`$x$`, `$$ `) or skip table cells (`---` would split the table), so those
// are matched here (`matchTyped`) and applied once the typing transaction
// reached JS (`watchTypedRules`): a JS turn after the key, as one more undo
// step that Ctrl+Z takes back to the typed text.
import {
  markRule,
  textblockRule,
  wrappingRule,
  type RichEditorSession,
  type RichInputRule,
  type RichMarkJSON,
  type RichNodeJSON,
  type RichStepJSON,
  type RichTransactionJSON,
} from "nsh/base"
import { INLINE_CALL_SPACE_TYPED, INLINE_CALL_TYPED, styleMarkOf, type StyleMark } from "./styleMarks"

/** The native rules Mycel adds over StarterKit's. */
export function typstInputRules(): RichInputRule[] {
  return [
    // `= ` … `====== ` at a paragraph's start: heading level 1–6 (`# ` still works).
    ...[1, 2, 3, 4, 5, 6].map((level) => textblockRule(`^={${level}}\\s$`, "heading", { level })),
    // `+ `: a Typst enum item (`1. ` still works).
    wrappingRule("^\\s*\\+\\s$", "orderedList"),
  ]
}

/** `*bold*` as Typst writes strong text (`**bold**` still works). The last group is the text. */
export const BOLD_RULES: readonly RichInputRule[] = [
  markRule("(?:^|\\s)(\\*\\*([^*\\s](?:[^*]*[^*\\s])?)\\*\\*)$", "bold"),
  markRule("(?:^|\\s)(\\*([^*\\s](?:[^*]*[^*\\s])?)\\*)$", "bold"),
]

/** `_emphasis_` as Typst writes it; a single `*` is bold, not italic. */
export const ITALIC_RULES: readonly RichInputRule[] = [markRule("(?:^|\\s)(_([^_\\s](?:[^_]*[^_\\s])?)_)$", "italic")]

/**
 * The closing `$` of `$a^2$`, already typed: inline math. Groups: the
 * delimited text and the source. Not after `$` or `\` (escaped), and not
 * with inner padding (`$ x $` is display math in Typst). Main's
 * `MATH_INLINE_INPUT`.
 */
export const MATH_INLINE_TYPED = /(?:^|[^$\\])(\$([^$\s](?:[^$]*[^$\s])?)\$)$/

/** What the text before the caret turns into, with the range it replaces (offsets in the textblock). */
export type TypedRule =
  | { kind: "mathBlock"; from: number; to: number }
  | { kind: "divider"; from: number; to: number }
  | { kind: "mathInline"; from: number; to: number; src: string }
  /** A styling call's body, with the call's mark over the marks around it. */
  | { kind: "styled"; from: number; to: number; text: string; mark: StyleMark; marks: RichMarkJSON[] }
  /** Another inline call, as Typst (`space`: typed with the space after it, which stays). */
  | { kind: "rawInline"; from: number; to: number; source: string; space: boolean; marks: RichMarkJSON[] }

/** Where the caret is, for `matchTyped`. */
export interface TypingContext {
  /** The textblock's text before the caret. */
  before: string
  /** The whole textblock's text. */
  text: string
  /** The textblock's type (`paragraph`, `codeBlock`, …). */
  block: string
  /** Inside a table cell, which holds paragraphs only. */
  inCell: boolean
  /** The caret is in inline code. */
  inCode: boolean
  /** The marks at the caret (what typed text gets). */
  marks?: RichMarkJSON[]
}

/** The rule the text just typed completes, or `null`. */
export function matchTyped(context: TypingContext): TypedRule | null {
  if (context.block === "codeBlock" || context.inCode) return null
  const { before, text } = context
  if (context.block === "paragraph" && !context.inCell && before === text) {
    // `$$ ` on an empty line starts display math; `---` a divider.
    if (/^\$\$\s$/.test(before)) return { kind: "mathBlock", from: 0, to: before.length }
    if (/^(?:---|—-)$/.test(before)) return { kind: "divider", from: 0, to: before.length }
  }
  const math = MATH_INLINE_TYPED.exec(before)
  if (math) {
    const [whole, delimited, src] = math
    if (whole && delimited && src) return { kind: "mathInline", from: before.length - delimited.length, to: before.length, src }
  }
  return matchInlineCall(context)
}

/** A typed inline call (`#name(..)[..]`, `#name(..) `), unless it is all its paragraph holds: that becomes a block when the caret leaves (`typedCode.ts`). */
function matchInlineCall(context: TypingContext): TypedRule | null {
  const { before, text } = context
  const marks = context.marks ?? []
  const whole = (from: number) => context.block === "paragraph" && from === 0 && before === text
  const call = INLINE_CALL_TYPED.exec(before)
  if (call) {
    const [source, name = "", args, body = ""] = call
    const from = before.length - source.length
    const mark = styleMarkOf(name, args)
    if (!mark && whole(from)) return null
    return mark && body
      ? { kind: "styled", from, to: before.length, text: body, mark, marks }
      : { kind: "rawInline", from, to: before.length, source, space: false, marks }
  }
  const bare = INLINE_CALL_SPACE_TYPED.exec(before)
  if (bare) {
    const from = before.length - bare[0].length
    if (whole(from)) return null
    return { kind: "rawInline", from, to: before.length, source: `#${bare[1] ?? ""}`, space: true, marks }
  }
  return null
}

/** The typing context at a caret `pos`, or `null` when it isn't in a textblock. */
export function typingContext(editor: RichEditorSession, pos: number): TypingContext | null {
  const at = editor.resolve(pos) as { parent?: string; start?: number; end?: number } | null
  if (!at || typeof at.parent !== "string" || typeof at.start !== "number" || typeof at.end !== "number") return null
  const inCell = editor.findParentNode("tableCell", pos) !== null || editor.findParentNode("tableHeader", pos) !== null
  return {
    before: editor.textBetween(at.start, pos, "\n"),
    text: editor.textBetween(at.start, at.end, "\n"),
    block: at.parent,
    inCell,
    inCode: editor.isActive("code"),
    marks: marksAt(editor, pos),
  }
}

/** The marks at `pos`, as `resolve` reports them. */
function marksAt(editor: RichEditorSession, pos: number): RichMarkJSON[] {
  const marks = (editor.resolve(pos) as { marks?: unknown }).marks
  if (!Array.isArray(marks)) return []
  return marks.flatMap((mark: unknown) =>
    typeof mark === "string" ? [{ type: mark }] : mark && typeof (mark as RichMarkJSON).type === "string" ? [mark as RichMarkJSON] : [],
  )
}

/** A step replacing `from..to` with `nodes` (ProseMirror's `replace` step as JSON). */
export function replaceStep(from: number, to: number, nodes: readonly RichNodeJSON[]): RichStepJSON {
  return nodes.length ? { stepType: "replace", from, to, slice: { content: nodes } } : { stepType: "replace", from, to }
}

/**
 * The transaction applying `rule`, matched in the textblock whose content
 * runs from `start` to `end`.
 */
export function typedTransaction(rule: TypedRule, start: number, end: number): RichTransactionJSON {
  switch (rule.kind) {
    case "mathBlock":
      // The paragraph becomes the block, selected, so its source opens to type in.
      return {
        steps: [replaceStep(start - 1, end + 1, [{ type: "mathBlock", attrs: { src: "" } }])],
        selection: { type: "node", anchor: start - 1, head: start - 1 },
      }
    case "divider":
      // A divider in the paragraph's place, the caret in a new paragraph after it.
      return {
        steps: [replaceStep(start - 1, end + 1, [{ type: "horizontalRule" }, { type: "paragraph" }])],
        selection: { type: "text", anchor: start + 1, head: start + 1 },
      }
    case "mathInline": {
      const from = start + rule.from
      return {
        steps: [replaceStep(from, start + rule.to, [{ type: "mathInline", attrs: { src: rule.src } }])],
        selection: { type: "text", anchor: from + 1, head: from + 1 },
      }
    }
    case "styled": {
      const from = start + rule.from
      const after = from + rule.text.length
      const mark: RichMarkJSON = rule.mark.attrs ? { type: rule.mark.type, attrs: rule.mark.attrs } : { type: rule.mark.type }
      return {
        steps: [replaceStep(from, start + rule.to, [{ type: "text", text: rule.text, marks: [...rule.marks, mark] }])],
        selection: { type: "text", anchor: after, head: after },
        // The text typed next is unstyled again, as after the call in Typst.
        storedMarks: rule.marks,
      }
    }
    case "rawInline": {
      const from = start + rule.from
      const atom: RichNodeJSON = { type: "rawInline", attrs: { source: rule.source }, ...(rule.marks.length ? { marks: rule.marks } : {}) }
      const space: RichNodeJSON[] = rule.space ? [{ type: "text", text: " ", ...(rule.marks.length ? { marks: rule.marks } : {}) }] : []
      const after = from + 1 + space.length
      return {
        steps: [replaceStep(from, start + rule.to, [atom, ...space])],
        selection: { type: "text", anchor: after, head: after },
      }
    }
  }
}

/**
 * Applies `matchTyped`'s rules after each typing transaction (origin
 * `input`): never after an undo, a paste or the app's own changes, so
 * undoing a rule leaves the typed text. Returns the function that stops it.
 */
export function watchTypedRules(editor: RichEditorSession): () => void {
  return editor.on("transaction", (event) => {
    const { origin, docChanged } = event as { origin?: string; docChanged?: boolean }
    if (origin !== "input" || !docChanged) return
    const selection = editor.selection
    if (selection.type !== "text" || selection.anchor === undefined || selection.anchor !== selection.head) return
    const pos = selection.anchor
    const context = typingContext(editor, pos)
    const rule = context && matchTyped(context)
    if (!rule) return
    const at = editor.resolve(pos) as { start: number; end: number }
    // Its own undo step (`closeHistory$`, the history's key): Ctrl+Z gives back the typed text.
    editor.dispatch({ ...typedTransaction(rule, at.start, at.end), meta: { "closeHistory$": true } })
  })
}
