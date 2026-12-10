// The blocks ↔ source sync (the web app's `test/source-sync.test.ts`), and the
// same edits applied to a real block editor's session.
import { createRichEditor, type RichEditorSession } from "nsh/base"
import { expect, test } from "nsh/test"
import { Samples, Typst } from "mycel-native"
import { mycelExtensions } from "../editor/schema"
import type { BlockDoc } from "../native/engine"
import { normalizeBlocks } from "./sourceMode"
import { applyBlocks, blockEdit, comparableBlocks, planBlocks, rebaseBlockEdit, SOURCE_META, textEdit, topLevelPositions } from "./sync"

const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })
const parse = (source: string) => JSON.parse(Typst.toBlocks(source)) as BlockDoc
const SAMPLE = Samples.source("sample.typ")
const editorOf = (doc: BlockDoc) =>
  createRichEditor({ extensions: mycelExtensions(), content: JSON.stringify(doc), format: "json" })
const docOf = (editor: RichEditorSession) => editor.getJSON() as unknown as BlockDoc
const sourceOf = (editor: RichEditorSession) => Typst.toTypst(JSON.stringify(editor.getJSON()))
/** The next turn, when a session's events have been posted. */
const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0))

test("textEdit is the one changed stretch between two texts", () => {
  expect(textEdit("hello world", "hello brave world")).toEqual({ from: 6, to: 6, insert: "brave " })
  expect(textEdit("abcabc", "abc")).toEqual({ from: 3, to: 6, insert: "" })
  expect(textEdit("same", "same")).toBeNull()
})

test("textEdit doesn't split a surrogate pair", () => {
  expect(textEdit("a😀b", "a😃b")).toEqual({ from: 1, to: 3, insert: "😃" })
})

test("blockEdit replaces only the blocks that differ", () => {
  expect(blockEdit([p("a"), p("b"), p("c")], [p("a"), p("B"), p("c")])).toEqual({ from: 1, to: 2, insert: [p("B")] })
  expect(blockEdit([p("a"), p("c")], [p("a"), p("b"), p("c")])).toEqual({ from: 1, to: 1, insert: [p("b")] })
  expect(blockEdit([p("a"), p("b")], [p("a")])).toEqual({ from: 1, to: 2, insert: [] })
  expect(blockEdit([p("a")], [p("a")])).toBeNull()
})

test("rebaseBlockEdit moves a typed edit past blocks added elsewhere meanwhile", () => {
  const base = [p("a"), p("b"), p("c")]
  // Typed: b → B. Someone added a block at the top meanwhile.
  const typed = blockEdit(base, [p("a"), p("B"), p("c")])!
  expect(rebaseBlockEdit(typed, base, [p("new"), p("a"), p("b"), p("c")])).toEqual({ from: 2, to: 3, insert: [p("B")] })
  expect(rebaseBlockEdit(typed, base, [p("a"), p("b"), p("c"), p("end")])).toEqual({ from: 1, to: 2, insert: [p("B")] })
})

test("rebaseBlockEdit keeps an edit made elsewhere in other blocks", () => {
  const base = [p("a"), p("b"), p("c"), p("d")]
  // Elsewhere: d → D. Typed: a → A.
  const typed = blockEdit(base, [p("A"), p("b"), p("c"), p("d")])!
  expect(rebaseBlockEdit(typed, base, [p("a"), p("b"), p("c"), p("D")])).toEqual({ from: 0, to: 1, insert: [p("A")] })
})

test("rebaseBlockEdit gives up when the typed blocks were changed elsewhere too", () => {
  const base = [p("a"), p("b"), p("c")]
  const typed = blockEdit(base, [p("a"), p("B"), p("c")])!
  expect(rebaseBlockEdit(typed, base, [p("a"), p("b!"), p("c")])).toBeNull()
})

for (const name of Samples.names()) {
  test(`${name}: the editor's blocks and the same blocks parsed from their source compare equal`, () => {
    // As the editor holds it: the schema's JSON, with a block id.
    const editor = docOf(editorOf(parse(Samples.source(name))))
    const first = (editor.content as { attrs?: Record<string, unknown> }[])[0]!
    first.attrs = { ...first.attrs, id: "block-1" }
    const reparsed = parse(Typst.toTypst(JSON.stringify(editor)))
    expect(blockEdit(comparableBlocks(editor, normalizeBlocks), comparableBlocks(reparsed, normalizeBlocks))).toBeNull()
  })
}

test("one edited paragraph is the only difference", () => {
  const edited = SAMPLE.replace("Mycel keeps documents", "Mycel stores documents")
  expect(edited).not.toBe(SAMPLE)
  const edit = blockEdit(comparableBlocks(parse(SAMPLE), normalizeBlocks), comparableBlocks(parse(edited), normalizeBlocks))!
  expect(edit.to - edit.from).toBe(1)
  expect(edit.insert.length).toBe(1)
})

/** The sample as the editor holds it, with block ids and an attribute the source doesn't hold. */
function editorSample(): BlockDoc {
  const doc = docOf(editorOf(parse(SAMPLE)))
  ;(doc.content as { attrs?: Record<string, unknown> }[]).forEach((block, i) => {
    if (block.attrs && "id" in block.attrs) block.attrs.id = `block-${i}`
  })
  doc.attrs = { ...(doc.attrs as Record<string, unknown>), defaultTemplateArgs: { paper: "a5" } }
  return doc
}

test("planBlocks: typing in one paragraph replaces that block and leaves attributes the source doesn't hold", () => {
  const edited = SAMPLE.replace("Mycel keeps documents", "Mycel stores documents")
  const plan = planBlocks(editorSample(), parse(edited), parse(SAMPLE), normalizeBlocks)!
  expect(plan.edit!.to - plan.edit!.from).toBe(1)
  expect(plan.edit!.insert.length).toBe(1)
  expect(plan.attrs).toEqual({})
})

test("planBlocks: source in step with the blocks changes nothing", () => {
  expect(planBlocks(editorSample(), parse(SAMPLE), parse(SAMPLE), normalizeBlocks)).toBeNull()
})

test("planBlocks: a typed edit lands where its block now is after blocks were added above it elsewhere", () => {
  const current = editorSample()
  ;(current.content as unknown[]).unshift(p("Added in another pane"))
  const edited = SAMPLE.replace("Mycel keeps documents", "Mycel stores documents")
  const plan = planBlocks(current, parse(edited), parse(SAMPLE), normalizeBlocks)!
  const unshifted = planBlocks(editorSample(), parse(edited), parse(SAMPLE), normalizeBlocks)!
  expect(plan.edit!.from).toBe(unshifted.edit!.from + 1)
  expect(plan.edit!.to - plan.edit!.from).toBe(1)
})

test("topLevelPositions steps over blocks with content and atoms alike", () => {
  const source = "= Title\n\n$ x^2 $\n\n- one\n- two\n\n#line()\n\nend\n"
  const editor = editorOf(parse(source))
  const blocks = (docOf(editor).content as { type: string }[])
  const positions = topLevelPositions(editor, blocks.length)
  // Each start holds its block; the last is the document's end.
  for (let i = 0; i < blocks.length; i++) {
    expect((editor.nodeAt(positions[i]!) as { type: string } | null)?.type).toBe(blocks[i]!.type)
  }
  expect(editor.nodeAt(positions[blocks.length]!)).toBeNull()
  expect(blocks.map((b) => b.type)).toContain("mathBlock")
})

test("applyBlocks replaces the typed block in the editor in one undoable step, marked as source mode's", async () => {
  const editor = editorOf(parse(SAMPLE))
  const transactions: { docChanged?: boolean; meta?: string[] }[] = []
  editor.on("transaction", (payload: unknown) => transactions.push(payload as { docChanged?: boolean; meta?: string[] }))
  const undo = editor.undoDepth
  const edited = SAMPLE.replace("Mycel keeps documents", "Mycel stores documents")
  expect(applyBlocks(editor, parse(edited), parse(SAMPLE), normalizeBlocks)).toBe(true)
  expect(sourceOf(editor)).toBe(Typst.toTypst(Typst.toBlocks(edited)))
  expect(editor.undoDepth).toBe(undo + 1)
  await nextTurn()
  expect(transactions.some((t) => t.docChanged && t.meta?.includes(SOURCE_META))).toBe(true)
  // In step again: nothing to do.
  expect(applyBlocks(editor, parse(edited), parse(edited), normalizeBlocks)).toBe(false)
})

test("applyBlocks keeps an edit made elsewhere in another block", () => {
  const source = "First.\n\n$ x $\n\nSecond.\n\nThird.\n"
  const editor = editorOf(parse(source))
  // Elsewhere: a paragraph added at the top (after the source was last in step).
  const base = parse(source)
  editor.dispatch({ steps: [{ stepType: "replace", from: 0, to: 0, slice: { content: [p("Added")] } }] })
  // Typed: Third. → Last.
  expect(applyBlocks(editor, parse(source.replace("Third.", "Last.")), base, normalizeBlocks)).toBe(true)
  expect(sourceOf(editor)).toBe(Typst.toTypst(Typst.toBlocks("Added\n\nFirst.\n\n$ x $\n\nSecond.\n\nLast.\n")))
})

test("applyBlocks leaves one empty paragraph for an empty source", () => {
  const editor = editorOf(parse("One.\n\n$ y $\n"))
  expect(applyBlocks(editor, parse(""), parse("One.\n\n$ y $\n"), normalizeBlocks)).toBe(true)
  const blocks = docOf(editor).content as { type: string; content?: unknown[] }[]
  expect(blocks.length).toBe(1)
  expect(blocks[0]!.type).toBe("paragraph")
  expect(blocks[0]!.content ?? []).toEqual([])
})
