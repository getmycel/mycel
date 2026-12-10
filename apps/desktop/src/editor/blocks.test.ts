import { createRichEditor, type RichNodeJSON } from "nsh/base"
import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { blockAt, deleteBlock, duplicateBlock, insertBlockBelow, nodeSize, rangeAt, topBlocks } from "./blocks"
import { mycelExtensions } from "./schema"

const SOURCE = "= Title\n\n- one\n- two\n\n$ x $\n\nEnd\n"

function editorOf(source: string) {
  return createRichEditor({ extensions: mycelExtensions(), content: Typst.toBlocks(source), format: "json" })
}
const typst = (editor: ReturnType<typeof editorOf>) => Typst.toTypst(JSON.stringify(editor.getJSON()))

test("positions add up as the editor counts them", () => {
  const editor = editorOf(SOURCE)
  const doc = editor.getJSON()
  const blocks = topBlocks(doc)
  expect(blocks.map((b) => b.node.type)).toEqual(["heading", "bulletList", "mathBlock", "paragraph"])
  // The editor's own idea of where each block starts.
  for (const block of blocks) expect(editor.nodeAt(block.from)?.type).toBe(block.node.type)
  expect(nodeSize(doc) - 2).toBe(blocks[blocks.length - 1]!.to)
})

test("a list item is a block of its own; anything else is its top-level block", () => {
  const doc = editorOf(SOURCE).getJSON()
  const list = topBlocks(doc)[1]!
  // Inside the second item's paragraph.
  const two = rangeAt(doc, [1, 1])!
  expect(blockAt(doc, two.from + 3)?.node.type).toBe("listItem")
  expect(blockAt(doc, two.from + 3)?.from).toBe(two.from)
  expect(blockAt(doc, list.from)?.node.type).toBe("bulletList")
  expect(blockAt(doc, 3)?.node.type).toBe("heading")
})

test("duplicate copies the block below it, delete removes it", () => {
  const editor = editorOf(SOURCE)
  editor.dispatch(duplicateBlock(editor.getJSON(), 3)!)
  expect(typst(editor)).toBe("= Title\n\n= Title\n\n- one\n- two\n\n$ x $\n\nEnd\n")
  editor.dispatch(deleteBlock(editor.getJSON(), 3)!)
  expect(typst(editor)).toBe(SOURCE)
  const two = rangeAt(editor.getJSON(), [1, 1])!
  editor.dispatch(deleteBlock(editor.getJSON(), two.from + 3)!)
  expect(typst(editor)).toBe("= Title\n\n- one\n\n$ x $\n\nEnd\n")
  const math = topBlocks(editor.getJSON())[2]!
  editor.dispatch(duplicateBlock(editor.getJSON(), math.from)!)
  expect(typst(editor)).toBe("= Title\n\n- one\n\n$ x $\n\n$ x $\n\nEnd\n")
})

test("deleting a list's last item takes the list, and the last block leaves a paragraph", () => {
  const editor = editorOf("- only\n")
  editor.dispatch(deleteBlock(editor.getJSON(), 3)!)
  expect((editor.getJSON().content ?? []).map((b: RichNodeJSON) => b.type)).toEqual(["paragraph"])
})

test("insert below adds a paragraph holding / after the top-level block", () => {
  const editor = editorOf(SOURCE)
  const two = rangeAt(editor.getJSON(), [1, 1])!
  editor.dispatch(insertBlockBelow(editor.getJSON(), two.from + 3)!)
  expect(typst(editor)).toContain("- two\n\n\\/\n\n$ x $")
  const caret = editor.selection.anchor!
  expect(editor.textBetween(caret - 1, caret)).toBe("/")
})
