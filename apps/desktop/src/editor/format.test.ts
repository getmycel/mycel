import { createRichEditor, setTextSelection } from "nsh/base"
import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { applyLink, clearFormatting, formatState, normalizeHref, removeLink, setColor, toggleFormat } from "./format"
import { mycelExtensions } from "./schema"

function selected() {
  const editor = createRichEditor({ extensions: mycelExtensions(), content: Typst.toBlocks("Hello world\n"), format: "json" })
  editor.run(setTextSelection(1, 6))
  return editor
}
const typst = (editor: ReturnType<typeof selected>) => Typst.toTypst(JSON.stringify(editor.getJSON()))

test("each mark toggles on the selection and shows as active", () => {
  const editor = selected()
  expect(formatState(editor).canFormat).toBe(true)
  editor.run(toggleFormat("bold"))
  expect(formatState(editor).active.bold).toBe(true)
  expect(typst(editor)).toBe("*Hello* world\n")
  editor.run(toggleFormat("bold"))
  editor.run(toggleFormat("highlight"))
  expect(typst(editor)).toBe("#highlight[Hello] world\n")
})

test("a colour colours the selection and None takes it off", () => {
  const editor = selected()
  editor.run(setColor("red"))
  expect(typst(editor)).toContain("red")
  expect(formatState(editor).color).toBe("red")
  editor.run(setColor(null))
  expect(typst(editor)).toBe("Hello world\n")
})

test("a link is set on the selection, edited at the caret and removed", () => {
  const editor = selected()
  expect(applyLink(editor, "example.com")).toBe(true)
  expect(typst(editor)).toBe('#link("https://example.com")[Hello] world\n')
  editor.run(setTextSelection(3))
  expect(formatState(editor).href).toBe("https://example.com")
  expect(applyLink(editor, "typst.app")).toBe(true)
  expect(typst(editor)).toBe('#link("https://typst.app")[Hello] world\n')
  editor.run(setTextSelection(3))
  expect(removeLink(editor)).toBe(true)
  expect(typst(editor)).toBe("Hello world\n")
})

test("clear formatting takes every mark off", () => {
  const editor = selected()
  editor.run(toggleFormat("bold"))
  editor.run(toggleFormat("italic"))
  editor.run(setTextSelection(1, 6))
  expect(editor.run(clearFormatting())).toBe(true)
  expect(typst(editor)).toBe("Hello world\n")
})

test("typed addresses get a scheme", () => {
  expect(normalizeHref(" example.com ")).toBe("https://example.com")
  expect(normalizeHref("me@example.com")).toBe("mailto:me@example.com")
  expect(normalizeHref("#intro")).toBe("#intro")
  expect(normalizeHref("mycel://page/1")).toBe("mycel://page/1")
})
