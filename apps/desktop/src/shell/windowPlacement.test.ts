import { expect, test } from "nsh/test"
import { fixedPlacement } from "./windowPlacement"

const DEFAULT = { width: 1280, height: 800 }
const kept = (mode: string, width = 2048, height = 1084) =>
  JSON.stringify({ mode, bounds: { origin: { x: 10, y: 20 }, size: { width, height } } })

test("a maximized placement keeps its mode and origin and takes the default size", () => {
  expect(JSON.parse(fixedPlacement(kept("maximized"), DEFAULT) ?? "null")).toEqual({
    mode: "maximized",
    bounds: { origin: { x: 10, y: 20 }, size: DEFAULT },
  })
})

test("a full-screen placement takes the default size too", () => {
  expect(JSON.parse(fixedPlacement(kept("fullScreen"), DEFAULT) ?? "null").bounds.size).toEqual(DEFAULT)
})

test("a normal placement, one already at the default size, none and a broken one are left alone", () => {
  expect(fixedPlacement(kept("normal"), DEFAULT)).toBe(null)
  expect(fixedPlacement(kept("maximized", 1280, 800), DEFAULT)).toBe(null)
  expect(fixedPlacement(null, DEFAULT)).toBe(null)
  expect(fixedPlacement("{", DEFAULT)).toBe(null)
})
