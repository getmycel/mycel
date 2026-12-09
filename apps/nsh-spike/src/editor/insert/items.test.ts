import { createRichEditor, insertText, redo, setTextSelection, undo } from "nsh/base"
import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { topBlocks } from "../blocks"
import { setDocAttr } from "../frontmatter/docAttr"
import { templateOf } from "../frontmatter/template"
import { mycelExtensions } from "../schema"
import { slashMenu } from "../slash"
import { pluginCallSource, pluginCommandItem, templateFunctionItem } from "./items"

const SOURCE = `#import "@preview/charged-ieee:0.1.4": ieee
#show: ieee.with(title: [A paper])

= Intro

/x
`

function editorOf(source = SOURCE) {
  return createRichEditor({ extensions: mycelExtensions(), content: Typst.toBlocks(source), format: "json" })
}
const typst = (editor: ReturnType<typeof editorOf>) => Typst.toTypst(JSON.stringify(editor.getJSON()))

/** The text of the last block (`/x`) as a range, where the block menu's query is. */
function lastQuery(editor: ReturnType<typeof editorOf>) {
  const last = topBlocks(editor.getJSON()).at(-1)!
  return { from: last.from + 1, to: last.to - 1 }
}

const COMMAND = {
  name: "github",
  label: "GitHub repo card",
  description: null,
  call: "repo-card",
  args: [{ name: "repo", type: "string", positional: true, placeholder: "typst/typst" }],
}

test("a document attribute is a step of its own: it shows and undoes", () => {
  const editor = editorOf()
  const before = templateOf(editor.getJSON())
  expect(before?.package).toBe("@preview/charged-ieee:0.1.4")
  setDocAttr(editor, "template", { ...before, items: ["ieee", "theorem"] })
  expect(templateOf(editor.getJSON())?.items).toEqual(["ieee", "theorem"])
  expect(typst(editor)).toContain("theorem")
  editor.run(undo())
  expect(templateOf(editor.getJSON())?.items).toEqual(before?.items)
  editor.run(redo())
  expect(templateOf(editor.getJSON())?.items).toEqual(["ieee", "theorem"])
})

test("a plugin command's item inserts the import and the call as raw Typst", () => {
  expect(pluginCallSource("@mycel/github-card:0.1.0", COMMAND)).toBe(
    '#import "@mycel/github-card:0.1.0": repo-card\n#repo-card("typst/typst")',
  )
  const editor = editorOf()
  pluginCommandItem("@mycel/github-card:0.1.0", COMMAND).run!(editor, lastQuery(editor), { suppress() {} })
  const source = typst(editor)
  expect(source).toContain('#import "@mycel/github-card:0.1.0": repo-card')
  expect(source).toContain('#repo-card("typst/typst")')
  expect(source).not.toContain("/x")
})

test("a template function's item imports it and inserts a call with a body", () => {
  const editor = editorOf()
  const item = templateFunctionItem({ name: "theorem", docs: "A theorem.", params: [{ name: null, kind: "positional", default: null }] })
  const state = slashMenu({ query: "theo", text: "/theo", from: 0, to: 5 }, editor.getJSON(), undefined, [item])
  expect(state?.items.map((i) => i.id)).toEqual(["fn:theorem"])
  item.run!(editor, lastQuery(editor), { suppress() {} })
  expect(templateOf(editor.getJSON())?.items).toEqual(["ieee", "theorem"])
  const call = topBlocks(editor.getJSON()).at(-1)!.node
  expect(call.type).toBe("functionBlock")
  expect(call.attrs).toMatchObject({ name: "theorem", hasBody: true })
  // A body with text round-trips to Typst (an empty one has nothing to write).
  editor.run(setTextSelection(lastQuery(editor).from + 1))
  editor.run(insertText("claim"))
  expect(typst(editor)).toMatch(/#theorem\[\s*claim\s*\]/)
  expect(typst(editor)).not.toContain("/x")
})
