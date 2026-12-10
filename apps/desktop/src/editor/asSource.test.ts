import { Typst } from "mycel-native"
import { expect, test } from "nsh/test"
import { isTableCall, rawConversion, tableConversion } from "./asSource"

const atom = { type: "rawTypst", attrs: { id: "b1", tight: null, label: "tab", source: "" } }

test("only a #table(..) call may open as a table", () => {
  for (const text of ["#table(columns: 2)", "table()", "  #table(\n)"]) expect(isTableCall(text)).toBe(true)
  for (const text of ["#tables()", "#grid(columns: 2)", "#figure(table())"]) expect(isTableCall(text)).toBe(false)
})

test("a table the block holds replaces the atom, keeping its id and label, caret in the first cell", () => {
  const tr = tableConversion(7, atom, "#table(columns: 2, [a], [b])", Typst.toBlocks)
  const step = tr?.steps[0] as unknown as { from: number; to: number; slice: { content: { type: string; attrs: Record<string, unknown> }[] } }
  expect(step.from).toBe(7)
  expect(step.to).toBe(8)
  expect(step.slice.content[0]?.type).toBe("table")
  expect(step.slice.content[0]?.attrs.id).toBe("b1")
  expect(step.slice.content[0]?.attrs.label).toBe("tab")
  expect(tr?.selection).toEqual({ type: "text", anchor: 11, head: 11 })
})

test("a call that isn't one table stays source", () => {
  expect(tableConversion(0, atom, "#grid(columns: 2)", Typst.toBlocks)).toBe(null)
  expect(tableConversion(0, atom, "#table(columns: 2, [a]) #table()", Typst.toBlocks)).toBe(null)
  expect(tableConversion(0, atom, "#table(", () => "not json")).toBe(null)
})

test("a call becomes a selected raw block of its source, keeping its attributes", () => {
  const call = { type: "functionCall", attrs: { id: "c", tight: true, label: null, name: "line", args: [] } }
  expect(rawConversion(3, call, "#line()")).toEqual({
    steps: [{ stepType: "replace", from: 3, to: 4, slice: { content: [{ type: "rawTypst", attrs: { id: "c", tight: true, label: null, source: "#line()" } }] } }],
    selection: { type: "node", anchor: 3 },
  })
})
