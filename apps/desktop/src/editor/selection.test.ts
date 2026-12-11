import { expect, test } from "nsh/test"
import type { RichNodeJSON, RichSelectionJSON } from "nsh/base"
import { selectionRange } from "./selection"

const DOC: RichNodeJSON = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Hello" }] },
    { type: "rawTypst", attrs: { source: "#line()" } },
    { type: "paragraph", content: [{ type: "text", text: "End" }] },
  ],
}
const at = (selection: RichSelectionJSON) =>
  selectionRange({ selection, getJSON: () => DOC, nodeAt: (pos) => (pos === 7 ? DOC.content![1]! : null) })

test("a selected block's range is the block, its caret its start, not the document's start", () => {
  expect(at({ type: "node", anchor: 7 })).toEqual({ from: 7, to: 8, head: 7 })
})

test("a text selection runs either way, the caret at its head", () => {
  expect(at({ type: "text", anchor: 4, head: 2 })).toEqual({ from: 2, to: 4, head: 2 })
  expect(at({ type: "text", anchor: 3, head: 3 })).toEqual({ from: 3, to: 3, head: 3 })
})

test("a select-all spans the whole document", () => {
  // "Hello" (7) + the block (1) + "End" (5).
  expect(at({ type: "all" })).toEqual({ from: 0, to: 13, head: 13 })
})
