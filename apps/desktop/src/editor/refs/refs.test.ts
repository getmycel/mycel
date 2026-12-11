import { createRichEditor, insertText, setTextSelection } from "nsh/base"
import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { topBlocks } from "../blocks"
import { mycelExtensions } from "../schema"
import { answerSource, askForSource, currentSourceAsk } from "./sourceDialog"
import { bibliographyFiles, citationKey, findDoi, formatBibtex, parseBibtex, pastedEntries, referenceKey } from "./bibtex"
import { createReferences, filterReferences, referenceQueryIn } from "./controller"
import { fetchDoiBibtex } from "./doi"
import { documentLabels } from "./labels"

const BIB = `@article{knuth84,
  author = {Knuth, Donald E.},
  title = {Literate Programming},
  journal = {The Computer Journal},
  year = {1984},
}
@book{west14, author = {Westerman, Ann and Lee, Bo and Cho, Di}, title = {Moss}, year = 2014}`

const SOURCE = `#set heading(numbering: "1.")

= Introduction <intro>

See here.

$ a + b = c $ <eq-sum>

#bibliography("refs.bib")
`

function editorOf(source = SOURCE) {
  return createRichEditor({ extensions: mycelExtensions(), content: Typst.toBlocks(source), format: "json" })
}

test("a .bib file reads as citation targets with author and year", () => {
  const found = parseBibtex(BIB)
  expect(found.map((t) => t.key)).toEqual(["knuth84", "west14"])
  expect(found[0]).toMatchObject({ kind: "citation", text: "Knuth, 1984", detail: "Literate Programming" })
  expect(found[1]?.text).toBe("Westerman et al., 2014")
})

test("a source is written one field per line, and a key avoids the taken ones", () => {
  const text = formatBibtex("lee2020", { type: "article", fields: [["author", "Lee, Bo"], ["title", "On {moss"], ["year", "2020"], ["pages", ""]] })
  expect(text).toBe("@article{lee2020,\n  author = {Lee, Bo},\n  title = {On moss},\n  year = {2020},\n}")
  expect(citationKey("Lee, Bo", "2020", "x", new Set())).toBe("lee2020")
  expect(citationKey("Lee, Bo", "2020", "x", new Set(["lee2020"]))).toBe("lee2020b")
  expect(pastedEntries(BIB, new Set(["knuth84"])).map((e) => e.key)).toEqual(["knuth84b", "west14"])
})

test("a DOI is found in text and in a doi.org link, without the sentence's punctuation", () => {
  expect(findDoi("see https://doi.org/10.1145/3290605.3300233.")).toBe("10.1145/3290605.3300233")
  expect(findDoi("(doi 10.1000/xyz123)")).toBe("10.1000/xyz123")
  expect(findDoi("nothing")).toBeUndefined()
})

test("the DOI lookup asks doi.org for BibTeX and words each failure", async () => {
  const answer = (status: number, body: string) => () => Promise.resolve({ ok: status < 300, status, text: () => Promise.resolve(body) })
  expect(await fetchDoiBibtex("10.1/x y", undefined, answer(200, "@article{a}"))).toBe("@article{a}")
  await expect(fetchDoiBibtex("10.1/x", undefined, answer(404, ""))).rejects.toThrow("No record found")
  await expect(fetchDoiBibtex("10.1/x", undefined, answer(200, "<html>"))).rejects.toThrow("no BibTeX")
  await expect(fetchDoiBibtex("10.1/x", undefined, () => Promise.reject(new Error("net")))).rejects.toThrow("Couldn't reach doi.org")
  let url = ""
  await fetchDoiBibtex("10.1/a b", undefined, (u) => ((url = u), answer(200, "@a{b}")()))
  expect(url).toBe("https://doi.org/10.1/a%20b")
})

test("a reference reads as its key and supplement; the document's bibliography names its files", () => {
  expect(referenceKey("@knuth84")).toEqual({ key: "knuth84", supplement: null })
  expect(referenceKey("@knuth84[p. 3]")).toEqual({ key: "knuth84", supplement: "p. 3" })
  expect(referenceKey("hello")).toBeUndefined()
  // Templates cite with the function: `#cite(<key>)`, also with other arguments.
  expect(referenceKey("#cite(<knuth84>)")).toEqual({ key: "knuth84", supplement: null })
  expect(referenceKey("#cite(<knuth84>, form: \"prose\")")).toEqual({ key: "knuth84", supplement: null })
  expect(referenceKey("#cite(label(\"knuth84\"))")).toBeUndefined()
  expect(bibliographyFiles(editorOf().getJSON())).toEqual(["refs.bib"])
  expect(bibliographyFiles(editorOf("= A\n").getJSON())).toBeUndefined()
})

test("the document's labels are found with where their blocks are", () => {
  const labels = documentLabels(editorOf().getJSON())
  expect(labels.map((l) => [l.key, l.kind, l.text])).toEqual([
    ["intro", "heading", "Introduction"],
    ["eq-sum", "equation", "Equation"],
  ])
  expect(labels[0]?.path).toEqual([1])
})

test("the @ query is a word's start before the caret, and filtering looks at the key, text and kind", () => {
  expect(referenceQueryIn("see @kn")).toEqual({ text: "@kn", query: "kn" })
  expect(referenceQueryIn("(@a")).toEqual({ text: "@a", query: "a" })
  expect(referenceQueryIn("mail me@x")).toBeUndefined()
  expect(referenceQueryIn("no at")).toBeUndefined()
  const targets = [...parseBibtex(BIB), ...documentLabels(editorOf().getJSON())]
  expect(filterReferences("section", targets).map((t) => t.key)).toEqual(["intro"])
  expect(filterReferences("source moss", targets).map((t) => t.key)).toEqual(["west14"])
  expect(filterReferences("", targets)).toHaveLength(4)
})

/** The editor with a caret at the end of the last paragraph's text after `typed`. */
function typedAt(typed: string) {
  const editor = editorOf(`${SOURCE}\nlast \n`)
  const last = topBlocks(editor.getJSON()).filter((b) => b.node.type === "paragraph").at(-1)!
  editor.run(setTextSelection(last.to - 1))
  editor.run(insertText(typed))
  return { editor, last }
}

test("typing @ offers the citations and labels, then Add a source…, and choosing one inserts the reference", () => {
  const { editor } = typedAt(" @")
  const refs = createReferences({ pageId: () => null })
  refs.attach(editor)
  refs.setCitations(parseBibtex(BIB))
  const found = refs.trigger.find(editor)
  expect(found).toMatchObject({ query: "", text: "@" })
  const items = refs.trigger.items(found!)
  const ids = items.map((i) => i.id)
  expect(ids).toEqual(["ref:intro", "ref:eq-sum", "ref:knuth84", "ref:west14", "ref::add-source"])
  const knuth = items.find((i) => i.id === "ref:knuth84")!
  knuth.run!(editor, { from: found!.from, to: found!.to }, { suppress() {} })
  expect(Typst.toTypst(JSON.stringify(editor.getJSON()))).toContain("last @knuth84 ")
})

test("a reference chip resolves to what it points at, and a key nothing has is unknown once the citations are read", () => {
  const editor = editorOf()
  const refs = createReferences({ pageId: () => null })
  refs.attach(editor)
  expect(refs.resolve("@intro")).toMatchObject({ text: "Introduction", unknown: false })
  // Before the bibliography is read, a missing key is only not known yet.
  expect(refs.resolve("@knuth84")).toMatchObject({ text: "@knuth84", unknown: false })
  refs.setCitations(parseBibtex(BIB))
  expect(refs.resolve("@knuth84[p. 3]")).toMatchObject({ text: "Knuth, 1984, p. 3", unknown: false })
  expect(refs.resolve("@nobody")).toMatchObject({ text: "@nobody", unknown: true })
  expect(refs.resolve("plain")).toBeUndefined()
})

test("Add a source… takes out the @query, and the dialog's answer is cited; cancelling puts the text back", async () => {
  const { editor } = typedAt(" @zz")
  const refs = createReferences({ pageId: () => null })
  refs.attach(editor)
  const found = refs.trigger.find(editor)!
  const add = refs.trigger.items(found).at(-1)!
  let suppressed = ""
  add.run!(editor, { from: found.from, to: found.to }, { suppress: (t) => (suppressed = t) })
  expect(Typst.toTypst(JSON.stringify(editor.getJSON()))).not.toContain("@zz")
  expect(currentSourceAsk()?.taken.has("intro")).toBe(true)
  answerSource(null)
  await Promise.resolve()
  await Promise.resolve()
  expect(Typst.toTypst(JSON.stringify(editor.getJSON()))).toContain("@zz")
  expect(suppressed).toBe("@zz")
  // The question queue is plain: a second ask waits for its turn.
  const pending = askForSource(["a"])
  expect(currentSourceAsk()?.taken.has("a")).toBe(true)
  answerSource({ text: "@misc{a}", keys: ["a"] })
  expect(await pending).toEqual({ text: "@misc{a}", keys: ["a"] })
})
