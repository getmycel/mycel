// The Contents tab's headings from the editor's document JSON, which heading
// the reader is at, and the files the Files tab and its "N unused" badge list.
import { expect, test } from "nsh/test"
import { activeHeading } from "./headingSpy"
import { fileGroups, unusedRows } from "./fileGroups"
import { outlineOf, sameOutline } from "./outline"
import type { PageFileEntry } from "./pageFiles"

const heading = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] })
const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })
const doc = (...content: unknown[]) => JSON.stringify({ type: "doc", content })

test("headings up to level 3 are listed in order, with their paths", () => {
  const entries = outlineOf(doc(heading(1, "One"), para("x"), heading(2, "Two"), heading(4, "Deep"), heading(3, "Three")))
  expect(entries.map((e) => [e.level, e.text, e.path])).toEqual([
    [1, "One", [0]],
    [2, "Two", [2]],
    [3, "Three", [4]],
  ])
})

test("a heading inside a function block is listed with its full path; an empty one is not", () => {
  const entries = outlineOf(doc(para("x"), { type: "typstBlock", content: [para("y"), heading(2, "Inside")] }, heading(1, "  ")))
  expect(entries.map((e) => [e.text, e.path])).toEqual([["Inside", [1, 1]]])
})

test("something that isn't a document has no headings", () => {
  expect(outlineOf("not json")).toEqual([])
  expect(outlineOf("{}")).toEqual([])
})

test("two outlines are the same when their headings are", () => {
  const a = outlineOf(doc(heading(1, "A")))
  expect(sameOutline(a, outlineOf(doc(heading(1, "A"))))).toBe(true)
  expect(sameOutline(a, outlineOf(doc(heading(1, "B"))))).toBe(false)
  expect(sameOutline(a, [])).toBe(false)
})

const entries = outlineOf(doc(heading(1, "One"), para("x"), heading(1, "Two"), para("y"), heading(1, "Three")))
const places = [0, 1, 2, 3, 4].map((i) => ({ path: [i], text: "", top: i * 300, height: 100 }))

test("at the very top the first heading is current", () => {
  expect(activeHeading(entries, places, { offset: 0, viewport: 400, content: 1500 })).toBe("0")
})

test("the last heading that reached the middle of the viewport is current", () => {
  // Offset 500: "Two" (top 600) is at 100 in the viewport, "Three" (1200) below it.
  expect(activeHeading(entries, places, { offset: 500, viewport: 400, content: 1500 })).toBe("2")
  // Offset 1100: "Three" is at 100.
  expect(activeHeading(entries, places, { offset: 1100, viewport: 400, content: 1700 })).toBe("4")
})

test("at the very bottom the last heading on screen is current, though it never reaches the middle", () => {
  // "Three" at 1200 is at 300 with offset 900; the content ends at 1300.
  expect(activeHeading(entries, places, { offset: 900, viewport: 400, content: 1300 })).toBe("4")
})

test("without headings nothing is current", () => {
  expect(activeHeading([], places, { offset: 0, viewport: 400, content: 1500 })).toBe(null)
})

const file = (path: string, kind: PageFileEntry["kind"] = "source"): PageFileEntry => ({ path, kind, key: path })

test("files are grouped as chapters, not included, sources, assets and packages", () => {
  const groups = fileGroups(
    [
      file("ch1.typ"),
      file("ch2.typ"),
      file("old.typ"),
      file("refs.bib"),
      file("fig.png", "asset"),
      file("packages/preview/cetz/0.3.0/lib.typ"),
      file("packages/preview/cetz/0.3.0/util.typ"),
    ],
    ["ch2.typ", "ch1.typ"],
    null,
  )
  expect(groups.map((g) => [g.id, g.rows.map((r) => r.label)])).toEqual([
    ["chapters", ["ch2.typ", "ch1.typ"]],
    ["not-included", ["old.typ"]],
    ["sources", ["refs.bib"]],
    ["assets", ["fig.png"]],
    ["packages", ["@preview/cetz:0.3.0"]],
  ])
})

test("a file the last settled compile didn't read is unused; while it had errors none is", () => {
  const entries = [file("ch1.typ"), file("fig.png", "asset"), file("spare.png", "asset"), file("packages/preview/x/1.0.0/a.typ")]
  const settled = fileGroups(entries, ["ch1.typ"], new Set(["fig.png"]))
  expect(unusedRows(settled).map((r) => r.path)).toEqual(["spare.png", "packages/preview/x/1.0.0"])
  expect(unusedRows(fileGroups(entries, ["ch1.typ"], null))).toEqual([])
})
