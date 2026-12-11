import { createRichEditor, setBlockType, setTextSelection } from "nsh/base"
import { expect, test } from "nsh/test"
import { Samples, Typst } from "mycel-native"
import { mycelExtensions } from "./schema"

for (const name of Samples.names()) {
  test(`${name} goes through the editor without a change`, () => {
    const blocks = Typst.toBlocks(Samples.source(name))
    // Typst → blocks → Typst, without the editor: what the editor must keep.
    const expected = Typst.toTypst(blocks)
    const editor = createRichEditor({ extensions: mycelExtensions(), content: blocks, format: "json" })
    expect(Typst.toTypst(JSON.stringify(editor.getJSON()))).toBe(expected)
  })
}

/** Block kinds the samples lack. */
const extras: Record<string, string> = {
  image: '= Pictures\n\n#image("pic.svg", alt: "A dot", width: 3cm)\n',
  include: '#include "part.typ"\n',
  // A header row, listed tracks, another named argument and both spans.
  table:
    "#table(\n  columns: (1fr, auto, 2cm),\n  stroke: 0.5pt,\n" +
    "  table.header([*Name*], [Kind], [Size]),\n" +
    "  table.cell(colspan: 2)[wide], [c],\n" +
    "  table.cell(rowspan: 2)[tall], [x], [y],\n" +
    "  [z], [w],\n)\n",
}

test("the table extra imports as a table block", () => {
  const doc = JSON.parse(Typst.toBlocks(extras.table!)) as { content: { type: string; attrs?: Record<string, unknown> }[] }
  expect(doc.content[0]?.type).toBe("table")
  expect(JSON.stringify(doc.content[0]?.attrs?.columns)).toBe('["1fr","auto","2cm"]')
})

for (const [name, source] of Object.entries(extras)) {
  test(`${/^[aeiou]/.test(name) ? "an" : "a"} ${name} goes through the editor without a change`, () => {
    const blocks = Typst.toBlocks(source)
    const expected = Typst.toTypst(blocks)
    const editor = createRichEditor({ extensions: mycelExtensions(), content: blocks, format: "json" })
    expect(Typst.toTypst(JSON.stringify(editor.getJSON()))).toBe(expected)
  })
}

test("a table cell holds paragraphs only, as a Typst cell does", () => {
  const blocks = Typst.toBlocks(extras.table!)
  const editor = createRichEditor({ extensions: mycelExtensions(), content: blocks, format: "json" })
  // doc > table (0) > row (1) > header cell (2) > paragraph (3): its text starts at 4.
  editor.run(setTextSelection(4))
  expect(editor.findParentNode("tableHeader", 4)).not.toBe(null)
  expect(editor.can(setBlockType("heading", { level: 1 }))).toBe(false)
})

test("a link keeps the target and rel Tiptap's editors gave it", () => {
  const link = { href: "https://example.com", target: "_blank", rel: "noopener noreferrer nofollow" }
  const text = { type: "text", text: "site", marks: [{ type: "link", attrs: link }] }
  const blocks = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [text] }] })
  const editor = createRichEditor({ extensions: mycelExtensions(), content: blocks, format: "json" })
  const back = editor.getJSON() as { content: { content: { marks: { attrs: Record<string, unknown> }[] }[] }[] }
  expect(back.content[0]?.content[0]?.marks[0]?.attrs).toMatchObject(link)
})
