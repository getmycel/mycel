import { createRichEditor } from "nsh/base"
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
}

for (const [name, source] of Object.entries(extras)) {
  test(`an ${name} goes through the editor without a change`, () => {
    const blocks = Typst.toBlocks(source)
    const expected = Typst.toTypst(blocks)
    const editor = createRichEditor({ extensions: mycelExtensions(), content: blocks, format: "json" })
    expect(Typst.toTypst(JSON.stringify(editor.getJSON()))).toBe(expected)
  })
}
