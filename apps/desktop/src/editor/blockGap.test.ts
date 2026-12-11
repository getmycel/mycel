import type { RichNodeJSON } from "nsh/base"
import { expect, test } from "nsh/test"
import { BLOCK_GAP, HEADING_GAP, gapDecorations } from "./blockGap"

const doc: RichNodeJSON = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Title" }] },
    { type: "paragraph", content: [{ type: "text", text: "Body" }] },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Next" }] },
  ],
}

test("every top-level block after the first gets room above it, more above a heading", () => {
  const found = gapDecorations(doc, 1)
  expect(found.map((d) => [d.from, d.attrs?.class])).toEqual([
    [7, `mt-[${BLOCK_GAP}px]`],
    [13, `mt-[${HEADING_GAP}px]`],
  ])
  expect(found.every((d) => d.kind === "node")).toBe(true)
})

test("the room grows with the zoom", () => {
  expect(gapDecorations(doc, 1.5)[0]?.attrs?.class).toBe(`mt-[${Math.round(BLOCK_GAP * 1.5)}px]`)
})
