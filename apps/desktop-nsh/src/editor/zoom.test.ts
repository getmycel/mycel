import { expect, test } from "nsh/test"
import { columnGutter, parseEditorZoom, sizedText, steppedZoom } from "./zoom"

test("the column is centred at its widest, with at least the text's own room beside it", () => {
  // 46rem at 100% in a 1216-point editor: 240 each side.
  expect(columnGutter(1216, 1)).toBe(240)
  // The zoom widens the column with its text.
  expect(columnGutter(1216, 1.5)).toBe(56)
  expect(columnGutter(600, 1)).toBe(40)
})

test("the zoom steps through the preview's levels within 50% and 300%, and a stored one out of range is 100%", () => {
  expect(steppedZoom(1, 1)).toBe(1.1)
  expect(steppedZoom(1, -1)).toBe(0.9)
  expect(steppedZoom(3, 1)).toBe(3)
  expect(steppedZoom(0.5, -1)).toBe(0.5)
  expect(parseEditorZoom("1.25")).toBe(1.25)
  expect(parseEditorZoom("9")).toBe(1)
  expect(parseEditorZoom(null)).toBe(1)
})

test("text sizes scale with the zoom", () => {
  expect(sizedText(16, 26, 1)).toBe("text-[16px] leading-[26px]")
  expect(sizedText(16, 26, 1.25)).toBe("text-[20px] leading-[32.5px]")
})
