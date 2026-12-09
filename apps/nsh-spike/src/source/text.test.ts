// Offsets between UTF-8 bytes, UTF-16 units and lines, the engine's
// highlighting as decorations, and the compiler's problems on the source.
import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { editorDiagnostics, sourceDiagnostics, DOC_FILE } from "./diagnostics"
import { highlight } from "../native/engine"
import { highlightDecorations, tagClass } from "./highlight"
import { lineStarts, PositionMap, utf16Offset } from "./text"

test("utf16Offset counts the characters before a UTF-8 byte", () => {
  const text = "aé😀b"
  // a: 1 byte, é: 2, 😀: 4 (two UTF-16 units), b: 1.
  expect(utf16Offset(text, 0)).toBe(0)
  expect(utf16Offset(text, 1)).toBe(1)
  expect(utf16Offset(text, 3)).toBe(2)
  expect(utf16Offset(text, 7)).toBe(4)
  expect(utf16Offset(text, 8)).toBe(5)
  // Past the end, the end.
  expect(utf16Offset(text, 100)).toBe(text.length)
  // Inside a character, its start.
  expect(utf16Offset(text, 2)).toBe(1)
  expect(utf16Offset(text, 5)).toBe(2)
})

test("lines and columns of UTF-16 offsets, both ways", () => {
  const text = "ab\n😀c\n\nend"
  expect(lineStarts(text)).toEqual([0, 3, 7, 8])
  const map = new PositionMap(text)
  expect(map.position(0)).toEqual({ line: 0, column: 0 })
  expect(map.position(2)).toEqual({ line: 0, column: 2 })
  expect(map.position(3)).toEqual({ line: 1, column: 0 })
  // The emoji is two units: `c` is at column 2.
  expect(map.position(5)).toEqual({ line: 1, column: 2 })
  expect(map.position(7)).toEqual({ line: 2, column: 0 })
  expect(map.position(text.length)).toEqual({ line: 3, column: 3 })
  expect(map.position(999)).toEqual({ line: 3, column: 3 })
  for (let offset = 0; offset <= text.length; offset++) expect(map.offset(map.position(offset))).toBe(offset)
  // A column past its line ends at the line's end.
  expect(map.offset({ line: 0, column: 50 })).toBe(2)
  expect(map.range(5, 3)).toEqual({ start: { line: 1, column: 2 }, end: { line: 1, column: 2 } })
})

test("highlighter tags take the web app's colours as tokens", () => {
  expect(tagClass("key")).toBe("text-syntax-key")
  expect(tagClass("typ-str")).toBe("text-syntax-str")
  expect(tagClass("math-delim")).toBe("text-syntax-punct")
  expect(tagClass("comment")).toContain("italic")
  expect(tagClass("error")).toBe(undefined)
  expect(tagClass("unknown")).toBe(undefined)
})

test("highlight spans become decorations on lines and columns", () => {
  const text = '#let x = "é"\n// note'
  const decorations = highlightDecorations(text, [
    { start: 0, end: 4, tag: "key" },
    { start: 9, end: 12, tag: "str" },
    { start: 13, end: 20, tag: "comment" },
    // Unknown tags, empty spans and spans past the text are left out.
    { start: 5, end: 6, tag: "nothing" },
    { start: 6, end: 6, tag: "key" },
    { start: 18, end: 40, tag: "key" },
  ])
  expect(decorations).toEqual([
    { range: { start: { line: 0, column: 0 }, end: { line: 0, column: 4 } }, class: "text-syntax-key" },
    { range: { start: { line: 0, column: 9 }, end: { line: 0, column: 12 } }, class: "text-syntax-str" },
    { range: { start: { line: 1, column: 0 }, end: { line: 1, column: 7 } }, class: "text-syntax-comment italic" },
  ])
})

test("problems in the page's file land on the text, by UTF-16 offset", () => {
  const compiled = "é = x\n#foo"
  const start = new TextEncoder().encode("é = x\n").length
  const list = sourceDiagnostics(
    [
      { error: true, message: "unknown variable: foo\nhint: define it", file: DOC_FILE, start, end: start + 4 },
      { error: false, message: "in a package", file: "@preview/x:0.1.0/lib.typ", start: 0, end: 1 },
      { error: true, message: "nowhere", file: null, start: null, end: null },
    ],
    compiled,
  )
  expect(list).toEqual([{ from: 6, to: 10, severity: "error", message: "unknown variable: foo" }])
  expect(editorDiagnostics(list, compiled)).toEqual([
    {
      range: { start: { line: 1, column: 0 }, end: { line: 1, column: 4 } },
      severity: "error",
      message: "unknown variable: foo",
    },
  ])
})

test("a compile's errors in the page point into the page's own file", async () => {
  const source = "= Héllo\n\n#nosuchthing\n"
  const out = await Typst.compile(90, source, 200)
  const list = sourceDiagnostics(out.problems, source)
  expect(list.length).toBeGreaterThan(0)
  expect(source.slice(list[0]!.from, list[0]!.to)).toBe("nosuchthing")
})

test("the engine's own highlighting colours a page's source", async () => {
  const text = "= Title\n#let x = \"s\" // note\n$x^2$"
  const decorations = highlightDecorations(text, await highlight(text))
  const at = (needle: string) => {
    const map = new PositionMap(text)
    const from = text.indexOf(needle)
    return map.range(from, from + needle.length)
  }
  expect(decorations).toContainEqual({ range: at("#let"), class: "text-syntax-key" })
  expect(decorations).toContainEqual({ range: at("\"s\""), class: "text-syntax-str" })
  expect(decorations.some((d) => (d.class ?? "").startsWith("text-syntax-comment"))).toBe(true)
})
