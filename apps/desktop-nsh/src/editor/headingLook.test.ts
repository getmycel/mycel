import type { RichNodeJSON } from "nsh/base"
import { expect, test } from "nsh/test"
import { headingNodeStyles, headingNumber, headingTextStyle, isTintedColor, numberSpacers, placeHeadings } from "./headingLook"
import { computeLooks, type LooksPort } from "./looks"

const STYLE = { family: "New Computer Modern", size: 14.4, weight: 700, italic: false, color: "#1f4e9c" }

test("a heading's number is what Typst printed before its own text", () => {
  expect(headingNumber("2.1 Background", "Background")).toBe("2.1")
  expect(headingNumber("Chapter 3: Methods", "Methods")).toBe("Chapter 3:")
  expect(headingNumber("Background", "Background")).toBe("")
  // Typed ahead of the compile: no number rather than a wrong one.
  expect(headingNumber("2.1 Background", "Backgrounds")).toBe("")
})

test("only a tinted colour shows: greys would vanish in one of the themes", () => {
  expect(isTintedColor("#1f4e9c")).toBe(true)
  expect(isTintedColor("#000000")).toBe(false)
  expect(isTintedColor("#f5f5f5")).toBe(false)
  expect(isTintedColor(null)).toBe(false)
})

test("a heading's style sets its family, size relative to the body, weight, style and tint", () => {
  expect(headingTextStyle(STYLE, 12, 1)).toEqual({ fontFamily: "New Computer Modern", fontSize: 19.2, lineHeight: 24, fontWeight: 700, fontStyle: "normal", color: "#1f4e9c" })
  expect(headingTextStyle({ ...STYLE, italic: true, color: "#222222", weight: 650 }, null, 1)).toEqual({ fontFamily: "New Computer Modern", fontWeight: 700, fontStyle: "italic" })
  // The editor zoom scales the size.
  expect(headingTextStyle(STYLE, 12, 1.5).fontSize).toBe(28.8)
})

const doc: RichNodeJSON = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Background" }] },
    { type: "paragraph", content: [{ type: "text", text: "Body" }] },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "More" }] },
  ],
}

test("looks go on the headings their paths still name: a style per level, a spacer per measured number", () => {
  const looks = {
    headings: [
      { path: [0], text: "2.1 Background", own: "Background", style: STYLE },
      { path: [1], text: "Body", own: "Body", style: STYLE },
      { path: [2], text: "2.2 More", own: "More", style: { ...STYLE, color: null } },
    ],
    bodySize: 12,
  }
  const placed = placeHeadings(doc, looks, 1)
  expect(placed.map((h) => [h.from, h.level, h.number])).toEqual([[0, 2, "2.1"], [18, 2, "2.2"]])
  // The first heading of a level gives the level its look.
  expect(headingNodeStyles(placed)).toEqual({ "heading[level=2]": placed[0]!.style! })
  expect(numberSpacers(placed, new Map(), 1)).toEqual([])
  // 20 points of number and half an em (19.2) of room after it.
  expect(numberSpacers(placed, new Map([[0, 20]]), 1)).toEqual([{ from: 1, kind: "widget", widget: "heading-number", side: -1, spec: { class: "w-[30px] h-px" } }])
})

test("a compile's looks carry how each heading printed and the body size", async () => {
  const asked: string[] = []
  const port: LooksPort = {
    serialize: async () => ({ source: "== Background\n\nBody\n", spans: [{ path: [0], id: null, start: 0, end: 13 }, { path: [1], id: null, start: 15, end: 19 }] }),
    editorRegions: async () => null,
    texts: async (ranges) => {
      asked.push(JSON.stringify(ranges))
      return [{ text: "2.1 Background", style: STYLE }, { text: "Body", style: { ...STYLE, size: 12, weight: 400 } }]
    },
    previewMain: async () => null,
    layoutRegions: async () => null,
  }
  const two: RichNodeJSON = { type: "doc", content: doc.content!.slice(0, 2) }
  const looks = await computeLooks(port, two, "== Background\n\nBody\n", [], [{ width: 595, height: 842 }], [])
  expect(asked).toEqual(["[[0,13],[15,19]]"])
  expect(looks?.headings).toEqual({ headings: [{ path: [0], text: "2.1 Background", own: "Background", style: STYLE }], bodySize: 12 })
})
