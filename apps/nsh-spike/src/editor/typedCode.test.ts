import { expect, test } from "nsh/test"
import { codeConversion, plainParagraphText, typedCall } from "./typedCode"

test("a complete call is typed code, an open one or prose isn't", () => {
  for (const text of ["#line()", '#image("a.png")', "#align(center)[hi]", "see #a.b(1)", '#text("(")[x]']) expect(typedCall(text)).toBe(true)
  for (const text of ["#line(", "#align(center)[hi", "issue #42", "plain", '#f("x)']) expect(typedCall(text)).toBe(false)
})

test("only plain paragraphs are read", () => {
  expect(plainParagraphText({ type: "paragraph", content: [{ type: "text", text: "#line()" }] })).toBe("#line()")
  expect(plainParagraphText({ type: "paragraph", content: [{ type: "text", text: "#x()", marks: [{ type: "code" }] }] })).toBe(undefined)
  expect(plainParagraphText({ type: "heading", content: [{ type: "text", text: "#line()" }] })).toBe(undefined)
})

test("a conversion replaces the paragraph where blocks may go", () => {
  const paragraph = { type: "paragraph", content: [{ type: "text", text: "#line()" }] }
  const call = { type: "functionCall", attrs: { name: "line", args: [] } }
  expect(codeConversion(paragraph, 4, "doc", 1, [call])?.steps).toEqual([
    { stepType: "replace", from: 4, to: 13, slice: { content: [call] } },
  ])
  expect(codeConversion(paragraph, 4, "listItem", 0, [call])).toBe(null)
  expect(codeConversion(paragraph, 4, "tableCell", 0, [call])).toBe(null)
  expect(codeConversion(paragraph, 4, "doc", 1, [paragraph])).toBe(null)
})
