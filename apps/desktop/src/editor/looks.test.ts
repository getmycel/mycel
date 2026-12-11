import type { RichNodeJSON } from "nsh/base"
import { expect, test } from "nsh/test"
import { computeLooks, computeProblems, cropDensity, cropPixels, layoutCache, problemBlocks, problemDecorations, rawDisplay, type LooksPort } from "./looks"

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

function port(calls: string[] = [], extra: Partial<LooksPort> = {}): LooksPort {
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
    previewMain: async () => null,
    layoutRegions: async () => null,
    ...extra,
  }
}

test("a rendered block gets its crop by position, cut from the preview's page, and one that draws nothing none", async () => {
  const calls: string[] = []
  const looks = await computeLooks(port(calls), doc, SOURCE, [], [PAGE], ["data:image/png;base64,AA"])
  expect(calls).toEqual(["[[4,11],[13,22]]"])
  expect(looks?.blocks.get(4)).toEqual({ source: "x^2", typst: "$ x^2 $", crops: [{ image: "data:image/png;base64,AA", page: PAGE, x: 10, y: 20, width: 50, height: 12 }] })
  expect(looks?.blocks.get(5)).toEqual({ source: "// a note", typst: "// a note", crops: [] })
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
  expect(looks.problems.get(0)).toEqual({ to: 4, path: [0], list: [{ severity: "error", message: "unknown variable: y" }] })
  expect(looks.problems.get(4)).toEqual({ to: 5, path: [1], list: [{ severity: "warning", message: "unused" }] })
  expect(looks.problems.size).toBe(2)
  const blocks = problemBlocks(looks)
  expect(blocks.map((b) => [b.from, b.to, b.error])).toEqual([[0, 4, true]])
  const [ruled] = problemDecorations(blocks)
  expect(ruled).toMatchObject({ from: 0, to: 4, kind: "node", attrs: { class: "border-l-2 pl-2 border-destructive" } })
  // Measured messages get room below the block.
  expect(problemDecorations(blocks, new Map([[0, 18]]))[0]?.attrs?.class).toBe("border-l-2 pl-2 border-destructive mb-[18px]")
})

test("a raw block that draws nothing reads as its comment or the packages it uses", () => {
  expect(rawDisplay("// a note")).toEqual({ kind: "comment", text: "a note" })
  expect(rawDisplay("/* one\n * two */")).toEqual({ kind: "note", text: "one\ntwo" })
  expect(rawDisplay("// ════\n// Setup\n// ════")).toEqual({ kind: "comment", text: "Setup" })
  expect(rawDisplay('#import "@preview/cetz:0.4.0": canvas, draw')).toEqual({ kind: "import", text: "Uses canvas, draw from cetz 0.4.0" })
  expect(rawDisplay('#import "@mycel/sdk:0.1.0": *')).toEqual({ kind: "import", text: "Uses everything from @mycel/sdk 0.1.0" })
  expect(rawDisplay("#let x = 1")).toBeUndefined()
})

// ---- Laid out again at the editor's width (`oneColumn.ts`) ----------------------

/** A PNG `data:` URI of just the signature and the IHDR header, `width` × `height` pixels. */
function pngHeader(width: number, height: number): string {
  const word = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
  const bytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...word(width), ...word(height)]
  return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`
}

// The same blocks after a template header of 15 bytes.
const HEADER = "#set text(9pt)\n"
const HEADED = HEADER + SOURCE
const AREA = { pageWidth: 595, left: 70, right: 70 }
const PREVIEW_CROP = { image: "data:image/png;base64,AA", page: PAGE, x: 10, y: 20, width: 50, height: 12 }
const LAID = pngHeader(1408, 2000)

interface LayoutCall {
  main: string
  source: string
  ranges: string
  width: number
}

/** A port whose document has a header, its text 455pt wide; `inColumn` puts the math block in a column of its page. */
function headedPort(
  layouts: LayoutCall[],
  mains: string[],
  options: { inColumn?: boolean; main?: string | null; stillInColumn?: boolean; laidSize?: { width: number; height: number } } = {},
) {
  return port([], {
    serialize: async () => ({
      source: HEADED,
      spans: [
        { path: [0], id: null, start: 15, end: 17 },
        { path: [1], id: null, start: 19, end: 26 },
        { path: [2], id: null, start: 28, end: 37 },
      ],
    }),
    editorRegions: async () => ({
      rects: [[{ page: 0, x: 10, y: 20, width: 50, height: 12, ...(options.inColumn ? { column: true } : {}) }], []],
      pages: [],
      textArea: AREA,
    }),
    previewMain: async () => {
      const main = options.main === undefined ? '#show: mycel-default\n#include "/doc.typ"\n' : options.main
      if (main !== null) mains.push(main)
      return main
    },
    layoutRegions: async (main, source, ranges, width) => {
      layouts.push({ main, source, ranges: JSON.stringify(ranges), width })
      return {
        rects: [[{ page: 0, x: 70, y: 30, width: 300, height: 20, ...(options.stillInColumn ? { column: true } : {}) }]],
        pages: [{ page: 0, image: LAID, ...(options.laidSize ? { size: options.laidSize } : {}) }],
      }
    },
  })
}

test("on text wider than the editor's column, a rendered block is cut from the page laid out again at the column", async () => {
  const layouts: LayoutCall[] = []
  const looks = await computeLooks(headedPort(layouts, []), doc, HEADED, [], [PAGE], [PREVIEW_CROP.image], { column: 300, cache: layoutCache() })
  const rule = "\n#set page(columns: 1, width: 440.00pt, margin: (left: 70.00pt, right: 70.00pt))\n"
  expect(layouts).toEqual([
    {
      main: '#show: mycel-default\n#include "/layout.typ"\n',
      source: HEADER + rule + SOURCE,
      ranges: JSON.stringify([[19 + rule.length, 26 + rule.length]]),
      // Drawn as wide as the preview's widest page needs: a page the rule doesn't reach isn't stretched.
      width: 1904,
    },
  ])
  // 440pt wide, and as tall as the drawn page says: 2000 / 1408 of that.
  expect(looks?.blocks.get(4)?.crops).toEqual([{ image: LAID, page: { width: 440, height: 625 }, x: 70, y: 30, width: 300, height: 20 }])
  expect(looks?.blocks.get(5)?.crops).toEqual([])
})

test("a laid-out page the rule didn't reach (a template's appendix) is cut at its own width", async () => {
  const looks = await computeLooks(headedPort([], [], { laidSize: { width: 595, height: 842 } }), doc, HEADED, [], [PAGE], [], { column: 300, cache: layoutCache() })
  // Drawn as wide as the 440pt pages, it is still a 595pt page: its rect is in its own points.
  expect(looks?.blocks.get(4)?.crops[0]?.page).toEqual({ width: 595, height: (595 * 2000) / 1408 })
})

test("the layout is kept while the laid-out text is the same, and made again at a new width", async () => {
  const layouts: LayoutCall[] = []
  const mains: string[] = []
  const cache = layoutCache()
  await computeLooks(headedPort(layouts, mains), doc, HEADED, [], [PAGE], [], { column: 300, cache })
  const again = await computeLooks(headedPort(layouts, mains), doc, HEADED, [], [PAGE], [], { column: 300, cache })
  expect(layouts).toHaveLength(1)
  expect(mains).toHaveLength(1)
  expect(again?.blocks.get(4)?.crops[0]?.image).toBe(LAID)
  await computeLooks(headedPort(layouts, mains), doc, HEADED, [], [PAGE], [], { column: 200, cache })
  expect(layouts).toHaveLength(2)
})

test("text that fits the column keeps the preview's crops unless the block is in a column of its page", async () => {
  const layouts: LayoutCall[] = []
  const fits = await computeLooks(headedPort(layouts, []), doc, HEADED, [], [PAGE], [PREVIEW_CROP.image], { column: 460, cache: layoutCache() })
  expect(layouts).toEqual([])
  expect(fits?.blocks.get(4)?.crops).toEqual([PREVIEW_CROP])
  const column = await computeLooks(headedPort(layouts, [], { inColumn: true }), doc, HEADED, [], [PAGE], [], { column: 0, cache: layoutCache() })
  expect(layouts.map((call) => call.source)).toEqual([HEADER + "\n#set page(columns: 1)\n" + SOURCE])
  expect(column?.blocks.get(4)?.crops[0]?.page.width).toBe(595)
})

test("without the preview's main file, or when the layout still finds a column, the preview's crop stays", async () => {
  const layouts: LayoutCall[] = []
  const noMain = await computeLooks(headedPort(layouts, [], { main: null }), doc, HEADED, [], [PAGE], [PREVIEW_CROP.image], { column: 300, cache: layoutCache() })
  expect(layouts).toEqual([])
  expect(noMain?.blocks.get(4)?.crops).toEqual([PREVIEW_CROP])
  const still = await computeLooks(headedPort(layouts, [], { inColumn: true, stillInColumn: true }), doc, HEADED, [], [PAGE], [PREVIEW_CROP.image], { column: 0, cache: layoutCache() })
  expect(still?.blocks.get(4)?.crops).toEqual([{ ...PREVIEW_CROP }])
})

test("a failed compile's problems land on their blocks without its pages", async () => {
  let regions = 0
  const issues = [{ message: "unknown variable: nope", error: true, file: "/doc.typ", start: 0, end: 1 }]
  const problems = await computeProblems(port([], { editorRegions: async () => (regions++, null) }), doc, SOURCE, issues)
  expect(problems?.get(0)?.list).toEqual([{ severity: "error", message: "unknown variable: nope" }])
  expect(regions).toBe(0)
  expect(await computeProblems(port(), doc, "Hi\n", issues)).toBeNull()
})

test("crops are drawn as sharp as the screen shows them, never below the old density", () => {
  // 110% on a 2× screen shows 1.6 × 1.1 × 2 pixels per point.
  expect(Math.abs(cropDensity(1.1, 2) - 3.52)).toBeLessThan(1e-9)
  expect(cropDensity(1, 1)).toBe(3.2)
  expect(cropDensity(1, Number.NaN)).toBe(3.2)
  expect(cropPixels(595, cropDensity(1.1, 2))).toBe(Math.round(595 * 3.52))
  expect(cropPixels(595, 20)).toBe(4000)
})
