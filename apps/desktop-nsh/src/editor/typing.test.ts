import { createRichEditor, setTextSelection } from "nsh/base"
import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { mycelExtensions } from "./schema"
import { matchTyped, typedTransaction, type TypingContext } from "./typing"

const at = (before: string, more: Partial<TypingContext> = {}): TypingContext => ({
  before,
  text: before,
  block: "paragraph",
  inCell: false,
  inCode: false,
  ...more,
})

test("$$ and a space on an empty line start display math", () => {
  expect(matchTyped(at("$$ "))).toEqual({ kind: "mathBlock", from: 0, to: 3 })
  expect(matchTyped(at("$$ ", { text: "$$ more" }))).toBe(null)
  expect(matchTyped(at("$$ ", { inCell: true }))).toBe(null)
})

test("--- on an empty line is a divider, but not in a table cell or code", () => {
  expect(matchTyped(at("---"))).toEqual({ kind: "divider", from: 0, to: 3 })
  expect(matchTyped(at("---", { inCell: true }))).toBe(null)
  expect(matchTyped(at("---", { block: "codeBlock" }))).toBe(null)
  expect(matchTyped(at("a---"))).toBe(null)
})

test("a closing $ makes inline math, not when escaped, doubled or padded", () => {
  expect(matchTyped(at("area $a^2$"))).toEqual({ kind: "mathInline", from: 5, to: 10, src: "a^2" })
  expect(matchTyped(at("$x$"))).toEqual({ kind: "mathInline", from: 0, to: 3, src: "x" })
  expect(matchTyped(at("\\$x$"))).toBe(null)
  expect(matchTyped(at("$ x $"))).toBe(null)
  expect(matchTyped(at("$$"))).toBe(null)
  expect(matchTyped(at("$x$", { inCode: true }))).toBe(null)
})

test("a rule's transaction makes the block the source asks for", () => {
  const editor = createRichEditor({ extensions: mycelExtensions(), content: Typst.toBlocks("Hi\n\n\\$x\\$\n"), format: "json" })
  // The second paragraph's text runs 5..8 ("Hi" is 1..3, its paragraph closes at 4).
  editor.run(setTextSelection(8))
  editor.dispatch(typedTransaction({ kind: "mathInline", from: 0, to: 3, src: "x" }, 5, 8))
  expect(Typst.toTypst(JSON.stringify(editor.getJSON()))).toBe("Hi\n\n$x$\n")
  expect(JSON.stringify(editor.getJSON())).toContain('"mathInline"')
})

test("a divider's transaction leaves the caret in a paragraph after it", () => {
  const editor = createRichEditor({ extensions: mycelExtensions(), content: Typst.toBlocks("Hi\n\nx\n"), format: "json" })
  editor.dispatch(typedTransaction({ kind: "divider", from: 0, to: 1 }, 5, 6))
  const doc = editor.getJSON()
  expect(doc.content?.map((block) => block.type)).toEqual(["paragraph", "horizontalRule", "paragraph"])
  expect(editor.selection.anchor).toBe(6)
})

test("a typed styling call is marked text, another call an inline atom", () => {
  expect(matchTyped(at("a #text(purple)[hi]"))).toEqual({
    kind: "styled", from: 2, to: 19, text: "hi", mark: { type: "color", attrs: { color: "purple" } }, marks: [],
  })
  expect(matchTyped(at("a #smallcaps[Hi]"))).toMatchObject({ kind: "styled", text: "Hi", mark: { type: "smallcaps" } })
  expect(matchTyped(at("a #box(width: 1cm)[x]"))).toMatchObject({ kind: "rawInline", source: "#box(width: 1cm)[x]", space: false })
  expect(matchTyped(at("a #emoji.face "))).toMatchObject({ kind: "rawInline", source: "#emoji.face", space: true })
  // Alone on its line, a call waits to become a block; escaped, it is text.
  expect(matchTyped(at("#align(center)[hi]"))).toBe(null)
  expect(matchTyped(at("a \\#text(red)[x]"))).toBe(null)
  expect(matchTyped(at("a #tag "))).toBe(null)
})

test("a styling call's transaction marks its body and stops the mark after it", () => {
  const editor = createRichEditor({ extensions: mycelExtensions(), content: Typst.toBlocks("Hi\n\nx\n"), format: "json" })
  editor.dispatch(typedTransaction({ kind: "styled", from: 0, to: 1, text: "hi", mark: { type: "color", attrs: { color: "purple" } }, marks: [] }, 5, 6))
  expect(Typst.toTypst(JSON.stringify(editor.getJSON()))).toBe("Hi\n\n#text(purple)[hi]\n")
})
