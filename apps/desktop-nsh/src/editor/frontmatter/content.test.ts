import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { createRichEditor } from "nsh/base"
import { mycelExtensions } from "../schema"
import { contentToDoc, debounced, docToContent } from "./content"

test("a content argument reads as a document and writes back as content, formatting kept", () => {
  const doc = contentToDoc("[Short *abstract* and _more_.]")
  expect(doc.type).toBe("doc")
  const back = docToContent(doc)
  expect(back.startsWith("[")).toBe(true)
  expect(back.endsWith("]")).toBe(true)
  expect(back).toContain("*abstract*")
  expect(back).toContain("_more_")
  // The editor holds it as a document of the schema: an edit round-trips.
  const editor = createRichEditor({ extensions: mycelExtensions(), content: doc, format: "json" })
  expect(docToContent(editor.getJSON())).toBe(back)
})

test("an empty content argument is one empty paragraph, and writes as []", () => {
  expect(contentToDoc("[]").content).toEqual([{ type: "paragraph" }])
  expect(docToContent(contentToDoc("[]"))).toBe("[]")
  expect(Typst.toTypst(JSON.stringify(contentToDoc(""))).trim()).toBe("")
})

test("debounced runs once after the last call, and flush runs a pending one now", async () => {
  let runs = 0
  const d = debounced(() => runs++, 10)
  d.schedule()
  d.schedule()
  await new Promise((r) => setTimeout(r, 30))
  expect(runs).toBe(1)
  d.schedule()
  d.flush()
  d.flush()
  expect(runs).toBe(2)
})
