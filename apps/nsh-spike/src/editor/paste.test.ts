import { expect, test } from "nsh/test"
import { looksLikeTypst, typstBlocks } from "./paste"

test("Typst markup reads as Typst", () => {
  for (const source of [
    "= Introduction\nSome text.",
    "- one\n- two",
    "+ first",
    '#figure(image("a.png"), caption: [A])',
    "Some *bold* text.",
    "Area is $pi r^2$.",
    "$ sum_(i=1)^n i $",
    "```rust\nfn main() {}\n```",
    "See the intro <intro>\nmore",
    "Call #lorem(5) here",
  ]) expect(looksLikeTypst(source)).toBe(true)
})

test("prose doesn't read as Typst", () => {
  for (const source of [
    "Just a plain sentence.",
    "Two paragraphs\n\nof plain prose.",
    "Costs $5 or $10 today",
    "a * b * c",
    "email me at a@b.com",
    "issue #42 is fixed",
  ]) expect(looksLikeTypst(source)).toBe(false)
})

test("pasted source imports as the blocks it writes", () => {
  expect(typstBlocks("= Title\n\n- a\n")?.map((block) => block.type)).toEqual(["heading", "bulletList"])
  expect(typstBlocks("")).toBe(null)
})
