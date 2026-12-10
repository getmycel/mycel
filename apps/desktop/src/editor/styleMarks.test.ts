import { expect, test } from "nsh/test"
import { isTypstColor, markStyles, styleMarkOf, typstColorHex } from "./styleMarks"

test("Typst colours show as hex", () => {
  expect(typstColorHex("purple")).toBe("#b10dc9")
  expect(typstColorHex("purple.lighten(20%)")).toBe("#b10dc9")
  expect(typstColorHex('rgb("#1e88e5")')).toBe("#1e88e5")
  expect(typstColorHex('rgb("f00")')).toBe("#ff0000")
  expect(typstColorHex("rgb(255, 0, 0)")).toBe("#ff0000")
  expect(typstColorHex("luma(50%)")).toBe("#808080")
  expect(typstColorHex("my-color")).toBe(undefined)
})

test("styling calls name their marks", () => {
  expect(styleMarkOf("text", "(purple)")).toEqual({ type: "color", attrs: { color: "purple" } })
  expect(styleMarkOf("text", "(fill: red)")).toEqual({ type: "color", attrs: { color: "red" } })
  expect(styleMarkOf("text", "(size: 12pt)")).toBe(undefined)
  expect(styleMarkOf("highlight", undefined)).toEqual({ type: "highlight" })
  expect(styleMarkOf("highlight", "(fill: aqua)")).toEqual({ type: "highlight", attrs: { fill: "aqua" } })
  expect(styleMarkOf("strong", undefined)).toEqual({ type: "bold" })
  expect(styleMarkOf("sub", "(x)")).toBe(undefined)
  expect(isTypstColor("oklch(50%, 0.1, 30deg)")).toBe(true)
  expect(isTypstColor("nope")).toBe(false)
})

test("the document's colours get their looks", () => {
  const doc = {
    type: "doc",
    content: [{ type: "paragraph", content: [
      { type: "text", text: "a", marks: [{ type: "color", attrs: { color: "purple" } }] },
      { type: "text", text: "b", marks: [{ type: "highlight", attrs: { fill: "aqua" } }] },
    ] }],
  }
  const styles = markStyles(doc)
  expect(styles["color[color=purple]"]).toEqual({ color: "#b10dc9" })
  expect(styles["highlight[fill=aqua]"]).toEqual({ backgroundColor: "#7fdbff" })
  expect(styles.smallcaps).toEqual({ fontVariant: ["small-caps"] })
})
