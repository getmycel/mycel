import { expect, test } from "nsh/test"
import { ONE_COLUMN, blocksToLayOut, columnPoints, layoutMain, layoutPageSize, layoutRule, pngSize, withRule } from "./oneColumn"

/** A PNG `data:` URI of just the signature and the IHDR header, `width` × `height` pixels. */
function pngHeader(width: number, height: number): string {
  const word = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
  const bytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...word(width), ...word(height)]
  return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`
}

test("the column goes to the engine in 10pt steps at the editor's scale, 0 when hidden", () => {
  expect(columnPoints(736, 1)).toBe(460)
  expect(columnPoints(735, 1)).toBe(450)
  expect(columnPoints(1472, 2)).toBe(460)
  expect(columnPoints(736, 2)).toBe(230)
  expect(columnPoints(0, 1)).toBe(0)
  expect(columnPoints(-80, 1)).toBe(0)
  expect(columnPoints(736, 0)).toBe(0)
})

test("text that fits the column is only set in one column; wider text gets a page as much narrower", () => {
  const area = { pageWidth: 595, left: 70, right: 70 }
  expect(layoutRule(area, 0)).toEqual({ rule: ONE_COLUMN, pageWidth: null })
  expect(layoutRule(undefined, 300)).toEqual({ rule: ONE_COLUMN, pageWidth: null })
  expect(layoutRule(area, 460)).toEqual({ rule: ONE_COLUMN, pageWidth: null })
  expect(layoutRule(area, 300)).toEqual({
    rule: "\n#set page(columns: 1, width: 440.00pt, margin: (left: 70.00pt, right: 70.00pt))\n",
    pageWidth: 440,
  })
})

test("blocks in a column, or all on narrowed text, are laid out again; a whole-page block and an empty one aren't", () => {
  const inColumn = [{ page: 0, x: 0, y: 0, width: 10, height: 10, column: true }]
  const plain = [{ page: 0, x: 0, y: 0, width: 10, height: 10 }]
  const cover = [{ page: 0, x: 0, y: 0, width: 595, height: 842, whole: true }]
  expect(blocksToLayOut([plain, inColumn, cover, []], false)).toEqual([1])
  expect(blocksToLayOut([plain, inColumn, cover, []], true)).toEqual([0, 1])
})

test("the rule goes after the template header, counted in UTF-8 bytes", () => {
  // "é" is two bytes: the first block starts at byte 15, not at character 14.
  const source = '#let t = "é"\n\n$ x $\n'
  const spans = [{ path: [0], id: null, start: 15, end: 20 }]
  const { text, shift } = withRule(source, spans, "\n#set page(columns: 1)\n")
  expect(shift).toBe(23)
  expect(text).toBe('#let t = "é"\n\n\n#set page(columns: 1)\n$ x $\n')
  expect(withRule("$ x $\n", [], "R").text).toBe("$ x $\nR")
})

test("the layout's main file includes the layout's copy of the page in its place", () => {
  expect(layoutMain('#show: mycel-default\n#include "/doc.typ"\n')).toBe('#show: mycel-default\n#include "/layout.typ"\n')
  expect(layoutMain("#show: x\n")).toBeNull()
})

test("laid-out pages are the widest preview page's size, with the rule's width", () => {
  const sizes = [{ width: 595, height: 842 }, { width: 842, height: 595 }]
  expect(layoutPageSize(sizes, { rule: ONE_COLUMN, pageWidth: null })).toEqual({ width: 842, height: 595 })
  expect(layoutPageSize(sizes, { rule: "", pageWidth: 440 })).toEqual({ width: 440, height: 595 })
  expect(layoutPageSize([], { rule: ONE_COLUMN, pageWidth: null })).toBeNull()
})

test("a PNG's pixel size comes from its header", () => {
  expect(pngSize(pngHeader(1408, 2000))).toEqual({ width: 1408, height: 2000 })
  expect(pngSize("data:image/jpeg;base64,AAAA")).toBeNull()
  expect(pngSize("data:image/png;base64,AA")).toBeNull()
})
