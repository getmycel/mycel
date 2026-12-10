// The preview's zoom as plain functions: the levels it steps through, the
// width a page shows at a zoom, and what a remembered zoom does in a pane too
// narrow for it.
import { keymap } from "nsh"
import { expect, test } from "nsh/test"
import { parseFollow, parseFolded, parseRailTab, parseRailWidth, parseZoom, RAIL_WIDTH } from "../pane/prefs"
import {
  DEFAULT_PAGE_WIDTH,
  FIT_MAX_WIDTH,
  PX_PER_PT,
  fitIfTooWide,
  offsetAround,
  scaleOf,
  shownWidth,
  stepZoom,
  wheelFactor,
  zoomKey,
  zoomLabel,
} from "./zoom"

const none = { control: false, platform: false, alt: false }

test("zoom steps through the levels from wherever it is, and stops at the ends", () => {
  expect(stepZoom(1, 1, 4)).toBe(1.1)
  expect(stepZoom(1, -1, 0.25)).toBe(0.9)
  // From "Fit" (a scale between levels) the next level in the direction.
  expect(stepZoom(0.8, 1, 4)).toBe(0.9)
  expect(stepZoom(0.8, -1, 0.25)).toBe(0.75)
  // Past the last level: the bound.
  expect(stepZoom(3, 1, 4)).toBe(4)
  expect(stepZoom(0.5, -1, 0.25)).toBe(0.25)
})

test("the zoom's label says Fit or the percentage", () => {
  expect(zoomLabel(null)).toBe("Fit")
  expect(zoomLabel(1.25)).toBe("125%")
  expect(zoomLabel(0.67)).toBe("67%")
})

test("a page fits the room up to a comfortable width, or shows at its natural size times the zoom", () => {
  expect(shownWidth(null, DEFAULT_PAGE_WIDTH, 500)).toBe(500)
  expect(shownWidth(null, DEFAULT_PAGE_WIDTH, 2000)).toBe(FIT_MAX_WIDTH)
  expect(shownWidth(1, 600, 100)).toBe(600 * PX_PER_PT)
  expect(shownWidth(2, 600, 100)).toBe(1200 * PX_PER_PT)
  expect(scaleOf(600 * PX_PER_PT, 600)).toBe(1)
})

test("a remembered zoom too wide for the pane fits instead", () => {
  expect(fitIfTooWide(null, 595, 300)).toBe(null)
  expect(fitIfTooWide(1, 595, 900)).toBe(1)
  expect(fitIfTooWide(2, 595, 900)).toBe(null)
})

test("a wheel's delta zooms smoothly, and the content under the pointer stays put", () => {
  expect(wheelFactor(0, "points")).toBe(1)
  expect(wheelFactor(100, "points") < 1).toBe(true)
  expect(wheelFactor(-100, "points") > 1).toBe(true)
  // A notch (a line) counts for more than one point.
  expect(wheelFactor(1, "lines") < wheelFactor(1, "points")).toBe(true)
  // Doubling the content with the pointer 100 down puts the same point under it.
  expect(offsetAround(50, 100, 2)).toBe(200)
  expect(offsetAround(0, 0, 0.5)).toBe(0)
})

test("Ctrl or Command with +, -, 0 are the zoom keys, and Alt makes them something else", () => {
  expect(zoomKey("+", { ...none, control: true })).toBe("in")
  expect(zoomKey("=", { ...none, platform: true })).toBe("in")
  expect(zoomKey("-", { ...none, control: true })).toBe("out")
  expect(zoomKey("0", { ...none, control: true })).toBe("reset")
  expect(zoomKey("0", none)).toBe(null)
  expect(zoomKey("-", { ...none, control: true, alt: true })).toBe(null)
  expect(zoomKey("a", { ...none, control: true })).toBe(null)
})

test("the zoom buttons' shortcuts are keystrokes the keymap labels", () => {
  for (const keys of ["mod+-", "mod+=", "mod+0"]) expect(keymap.label(keys).length > 0).toBe(true)
})

test("what is remembered is read as the web app wrote it", () => {
  expect(parseZoom(null)).toBe(null)
  expect(parseZoom("1.5")).toBe(1.5)
  expect(parseZoom("9")).toBe(null)
  expect(parseZoom("junk")).toBe(null)
  expect(parseFollow(null)).toBe(true)
  expect(parseFollow("0")).toBe(false)
  expect(parseRailTab("files")).toBe("files")
  expect(parseRailTab(null)).toBe("contents")
  expect(parseFolded("1")).toBe(true)
  expect(parseFolded("0")).toBe(false)
  expect(parseFolded(null)).toBe(null)
  expect(parseRailWidth(null)).toBe(RAIL_WIDTH.initial)
  expect(parseRailWidth("9999")).toBe(RAIL_WIDTH.max)
  expect(parseRailWidth("10")).toBe(RAIL_WIDTH.min)
  expect(parseRailWidth("300")).toBe(300)
})
