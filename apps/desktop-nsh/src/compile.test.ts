import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"

test("a request to a host no plugin allows is refused and reported", async () => {
  const out = await Typst.compile(
    90,
    '#import "@mycel/sdk:0.1.0": request\n#let r = request("https://example.com/data.json")\n#r.status: #r.at("error", default: "")',
    600,
  )
  expect(out.ok).toBe(true)
  expect(out.blocked).toEqual(["example.com"])
})

test("a compile error keeps no pages and names its place", async () => {
  const out = await Typst.compile(91, "= Title\n#unknown-function()", 600)
  expect(out.ok).toBe(false)
  expect(out.problems[0].error).toBe(true)
  expect(out.problems[0].file).toBe("/doc.typ")
  expect(out.problems[0].start).toBe(9)
})

test("pages come as PNG images", async () => {
  const out = await Typst.compile(92, "= One\n#pagebreak()\n= Two", 600)
  expect(out.ok).toBe(true)
  expect(out.pages.length).toBe(2)
  expect(out.pages[0].startsWith("data:image/png;base64,")).toBe(true)
})
