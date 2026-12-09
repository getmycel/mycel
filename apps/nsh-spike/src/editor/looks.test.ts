import type { RichNodeJSON } from "nsh/base"
import { expect, test } from "nsh/test"
import { computeLooks, problemDecorations, rawDisplay, type LooksPort } from "./looks"

// "Hi", then a math block and a raw Typst comment: positions 0, 4 and 5.
const doc: RichNodeJSON = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Hi" }] },
    { type: "mathBlock", attrs: { src: "x^2" } },
    { type: "rawTypst", attrs: { source: "// a note" } },
  ],
}
const SOURCE = "Hi\n\n$ x^2 $\n\n// a note\n"
const PAGE = { width: 595, height: 842 }

function port(calls: string[] = []): LooksPort {
  return {
    serialize: async () => ({
      source: SOURCE,
      spans: [
        { path: [0], id: null, start: 0, end: 2 },
        { path: [1], id: null, start: 4, end: 11 },
        { path: [2], id: null, start: 13, end: 22 },
      ],
    }),
    editorRegions: async (ranges) => {
      calls.push(JSON.stringify(ranges))
      return { rects: [[{ page: 0, x: 10, y: 20, width: 50, height: 12 }], []], pages: [] }
    },
    texts: async () => null,
  }
}

test("a rendered block gets its crop by position, cut from the preview's page, and one that draws nothing none", async () => {
  const calls: string[] = []
  const looks = await computeLooks(port(calls), doc, SOURCE, [], [PAGE], ["data:image/png;base64,AA"])
  expect(calls).toEqual(["[[4,11],[13,22]]"])
  expect(looks?.blocks.get(4)).toEqual({ source: "x^2", crops: [{ image: "data:image/png;base64,AA", page: PAGE, x: 10, y: 20, width: 50, height: 12 }] })
  expect(looks?.blocks.get(5)).toEqual({ source: "// a note", crops: [] })
})

test("looks of a compile of other text are none: its offsets don't point into this document", async () => {
  expect(await computeLooks(port(), doc, "Hi\n", [], [PAGE], [])).toBeNull()
})

test("a problem lands on the block its offset is in, hints dropped, and decorates it unless it is rendered", async () => {
  const issues = [
    { message: "unknown variable: y\nhint: did you mean x?", error: true, file: "/doc.typ", start: 0, end: 1 },
    { message: "unused", error: false, file: "/doc.typ", start: 6, end: 7 },
    { message: "elsewhere", error: true, file: "/other.typ", start: 0, end: 1 },
  ]
  const looks = (await computeLooks(port(), doc, SOURCE, issues, [PAGE], []))!
  expect(looks.problems.get(0)).toEqual({ to: 4, list: [{ severity: "error", message: "unknown variable: y" }] })
  expect(looks.problems.get(4)).toEqual({ to: 5, list: [{ severity: "warning", message: "unused" }] })
  expect(looks.problems.size).toBe(2)
  const decorations = problemDecorations(looks)
  expect(decorations).toHaveLength(1)
  expect(decorations[0]).toMatchObject({ from: 0, to: 4, kind: "node" })
})

test("a raw block that draws nothing reads as its comment or the packages it uses", () => {
  expect(rawDisplay("// a note")).toEqual({ kind: "comment", text: "a note" })
  expect(rawDisplay("/* one\n * two */")).toEqual({ kind: "note", text: "one\ntwo" })
  expect(rawDisplay("// ════\n// Setup\n// ════")).toEqual({ kind: "comment", text: "Setup" })
  expect(rawDisplay('#import "@preview/cetz:0.4.0": canvas, draw')).toEqual({ kind: "import", text: "Uses canvas, draw from cetz 0.4.0" })
  expect(rawDisplay('#import "@mycel/sdk:0.1.0": *')).toEqual({ kind: "import", text: "Uses everything from @mycel/sdk 0.1.0" })
  expect(rawDisplay("#let x = 1")).toBeUndefined()
})
