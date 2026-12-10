import { createRichEditor, setTextSelection, type RichExtension } from "nsh/base"
import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { mycelExtensions } from "../schema"
import { createPageLinks, MISSING_KEY } from "./controller"
import { filterPages, pageLinkHref, pageLinkId, pageLinksInDoc, pageQueryIn } from "./pageLinks"

const SOURCE = '= Notes\n\nSee #link("mycel://page/abc")[the *first* page] and #link("https://example.com")[web] then #link("mycel://page/xyz")[other].\n'

function editorOf(source = SOURCE, extra: RichExtension[] = []) {
  return createRichEditor({ extensions: [...mycelExtensions(), ...extra], content: Typst.toBlocks(source), format: "json" })
}

test("a page link's href holds the page's id", () => {
  expect(pageLinkHref("abc")).toBe("mycel://page/abc")
  expect(pageLinkId("mycel://page/abc?x=1")).toBe("abc")
  expect(pageLinkId("https://example.com")).toBeUndefined()
  expect(pageLinkId(null)).toBeUndefined()
})

test("page links are found where the editor counts them, a link with a mark in it as one", () => {
  const editor = editorOf()
  const links = pageLinksInDoc(editor.getJSON())
  expect(links.map((l) => l.id)).toEqual(["abc", "xyz"])
  expect(editor.textBetween(links[0]!.from, links[0]!.to)).toBe("the first page")
  expect(editor.textBetween(links[1]!.from, links[1]!.to)).toBe("other")
})

test("the page search puts titles that start with the query first", () => {
  const pages = [
    { id: "1", title: "My thesis", location: "Work" },
    { id: "2", title: "Thesis notes" },
    { id: "3", title: "Groceries" },
  ]
  expect(filterPages("thes", pages).map((p) => p.id)).toEqual(["2", "1"])
  expect(filterPages("work thes", pages).map((p) => p.id)).toEqual(["1"])
  expect(filterPages("", pages)).toHaveLength(3)
})

test("[[ opens a query at the caret, and only one without brackets or breaks", () => {
  expect(pageQueryIn("see [[the th")).toMatchObject({ query: "the th", text: "[[the th", start: 4 })
  expect(pageQueryIn("see [[a]] and")).toBeUndefined()
  expect(pageQueryIn("plain")).toBeUndefined()
  expect(pageQueryIn("[[")?.query).toBe("")
})

test("the trigger finds [[ in a paragraph and the menu always offers a new page", () => {
  const links = createPageLinks({ pageId: () => null })
  const editor = editorOf("= Notes\n\nSee [[zz\n", [links.extension])
  links.attach(editor)
  // The caret at the end of the last paragraph.
  const doc = editor.getJSON()
  const size = (doc.content ?? []).slice(0, -1).reduce((sum, n) => sum + 2 + (n.content ?? []).reduce((s, c) => s + (c.text?.length ?? 0), 0), 0)
  editor.run(setTextSelection(size + 1 + "See [[zz".length))
  const found = links.trigger.find(editor)
  expect(found).toMatchObject({ query: "zz", text: "[[zz" })
  expect(links.trigger.items(found!).some((i) => i.id === "page:new")).toBe(true)
})

test("links to pages that are gone are marked through decorations, not the document", () => {
  const links = createPageLinks({ pageId: () => null })
  const editor = editorOf(SOURCE, [links.extension])
  // The decorations' key belongs to the extension's plugin.
  expect(() => editor.setDecorations(MISSING_KEY, [])).not.toThrow()
  expect(JSON.stringify(editor.getJSON())).toContain("mycel://page/abc")
})
