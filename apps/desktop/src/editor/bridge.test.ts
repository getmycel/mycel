import { createRichEditor, insertContent, setTextSelection, undo } from "nsh/base"
import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { caretLocation, createEditorBridge, measuredBox, replaceBlocks, revealDecoration, revealPath, textLength } from "./bridge"
import { mycelExtensions } from "./schema"

const SOURCE = "= Notes\n\nHello world\n\n- one\n- two\n\n$ x^2 $\n"

function editorOf(source = SOURCE) {
  return createRichEditor({ extensions: mycelExtensions(), content: Typst.toBlocks(source), format: "json" })
}

test("the caret's location is its block's path and the text before it", () => {
  const editor = editorOf()
  // "= Notes" is 0..7; "Hello world"'s text starts at 8, so 13 is after "Hello".
  editor.run(setTextSelection(13))
  expect(caretLocation(editor)).toEqual({ path: [1], text: "Hello" })
})

test("revealing a path puts the caret in its text, after the prefix's text", () => {
  const editor = editorOf()
  expect(revealPath(editor, [1], "Hel")).toBe(true)
  expect(caretLocation(editor)).toEqual({ path: [1], text: "Hel" })
  // Into a list: the first item's paragraph.
  expect(revealPath(editor, [2, 1])).toBe(true)
  expect(caretLocation(editor)?.path).toEqual([2, 1])
  // An atom is selected as a whole.
  expect(revealPath(editor, [3])).toBe(true)
  expect(editor.selection.type).toBe("node")
  expect(revealPath(editor, [9])).toBe(false)
})

test("markup before a point does not count as text", () => {
  expect(textLength("= Hea")).toBe(3)
  expect(textLength("some *bo")).toBe(7)
})

test("another pane's blocks replace the document and keep the caret", () => {
  const editor = editorOf()
  editor.run(setTextSelection(13))
  replaceBlocks(editor, Typst.toBlocks("= Notes\n\nHello world, again\n"))
  expect(Typst.toTypst(JSON.stringify(editor.getJSON()))).toContain("Hello world, again")
  expect(caretLocation(editor)).toEqual({ path: [1], text: "Hello" })
})

const TEMPLATED = '#import "@preview/charged-ieee:0.1.4": ieee\n#show: ieee.with(title: [A paper])\n\nHello world\n'

test("another pane's template comes with its blocks, as one change, without an undo step of its own", async () => {
  const editor = editorOf()
  const bridge = createEditorBridge(editor, measuredBox())
  let changes = 0
  bridge.onChange(() => changes++)
  // As the other pane's editor reports its document: what the echo check compares.
  const given = JSON.stringify(editorOf(TEMPLATED).getJSON())
  replaceBlocks(editor, given)
  await settled()
  expect(editor.getJSON().attrs?.template).toEqual(JSON.parse(given).attrs.template)
  expect(JSON.stringify(editor.getJSON())).toBe(given)
  expect(changes).toBe(1)
  // Undo takes back the blocks the other pane gave; the template it wrote stays.
  editor.run(undo())
  expect(editor.getJSON().attrs?.template).toEqual(JSON.parse(given).attrs.template)
  expect(editor.undoDepth).toBe(0)
  // A document without one takes it away.
  replaceBlocks(editor, Typst.toBlocks("Hello world\n"))
  expect(editor.getJSON().attrs?.template ?? null).toBe(null)
  bridge.dispose()
})

/** Session events arrive after the call that caused them. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

test("the bridge reports edits and caret moves apart, and stops when disposed", async () => {
  const editor = editorOf()
  const box = measuredBox()
  const bridge = createEditorBridge(editor, box)
  let changes = 0
  let moves = 0
  let scrolls = 0
  bridge.onChange(() => changes++)
  bridge.onCaretMove(() => moves++)
  bridge.onScroll(() => scrolls++)
  editor.run(setTextSelection(3))
  await settled()
  expect([changes, moves]).toEqual([0, 1])
  editor.run(insertContent("x"))
  await settled()
  expect(changes).toBe(1)
  expect(moves).toBe(1)
  box.setViewport(300)
  box.setContent(900)
  expect(scrolls).toBe(2)
  expect(bridge.scroll()).toEqual({ offset: 0, viewport: 300, content: 900 })
  expect(JSON.parse(bridge.blocks()).type).toBe("doc")
  bridge.dispose()
  editor.run(setTextSelection(4))
  await settled()
  expect(moves).toBe(1)
})

test("setting decorations isn't a caret move, even after an edit moved the caret", async () => {
  const editor = editorOf()
  const bridge = createEditorBridge(editor, measuredBox())
  let moves = 0
  bridge.onCaretMove(() => moves++)
  editor.setDecorations("mycelReveal", [revealDecoration(1, 5, false)])
  await settled()
  expect(moves).toBe(0)
  editor.run(setTextSelection(3))
  editor.run(insertContent("x"))
  editor.setDecorations("mycelReveal", [])
  await settled()
  expect(moves).toBe(1)
  editor.run(setTextSelection(2))
  await settled()
  expect(moves).toBe(2)
})

test("a revealed block is lit, then fades", () => {
  expect(revealDecoration(9, 22, false)).toEqual({ from: 9, to: 22, kind: "node", attrs: { class: "rounded-(--radius-sm) bg-primary/25" } })
  const fading = revealDecoration(9, 22, true).attrs?.class as string
  expect(fading).toContain("bg-transparent")
  expect(fading).toContain("transition-colors")
})
