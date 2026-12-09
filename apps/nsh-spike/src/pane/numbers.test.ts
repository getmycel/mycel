// The heading numbers of the rail's Contents, asked of the real engine.
import { expect, test } from "nsh/test"
import { closeEngine, compile, serialize, toBlocks } from "../native/engine"
import { headingNumber, headingNumbers, withNumbers } from "./numbers"
import { entryKey, outlineOf } from "./outline"

test("the number is what Typst printed before the heading's own words", () => {
  expect(headingNumber("2.1 Methods", "Methods")).toBe("2.1")
  expect(headingNumber("Chapter 3: Results", "Results")).toBe("Chapter 3:")
  expect(headingNumber("Results", "Results")).toBe("")
  expect(headingNumber("1. Intro", "Different")).toBe("")
})

test("headings are numbered as the engine printed them", async () => {
  const blocks = await toBlocks('#set heading(numbering: "1.1")\n\n= Alpha\n\n== Beta\n\n== Gamma\n\n= Delta\n')
  const written = await serialize(blocks)
  const out = await compile(71, written.source, 300)
  expect(out.ok).toBe(true)
  const entries = outlineOf(blocks)
  expect(entries.map((e) => e.text)).toEqual(["Alpha", "Beta", "Gamma", "Delta"])
  const numbers = await headingNumbers(entries, blocks, written.source, 71)
  expect(numbers).not.toBe(null)
  expect(withNumbers(entries, numbers).map((e) => e.number)).toEqual(["1", "1.1", "1.2", "2"])
  await closeEngine(71)
})

test("a document without numbering has none, and a document that changed since the compile keeps what was shown", async () => {
  const blocks = await toBlocks("= Alpha\n\n= Beta\n")
  const written = await serialize(blocks)
  await compile(72, written.source, 300)
  const entries = outlineOf(blocks)
  const none = await headingNumbers(entries, blocks, written.source, 72)
  expect([...(none?.values() ?? [])]).toEqual(["", ""])
  expect(await headingNumbers(entries, blocks, "= Something else", 72)).toBe(null)
  expect(await headingNumbers(entries, blocks, null, 72)).toBe(null)
  expect(entryKey(entries[1]!)).toBe("1")
  await closeEngine(72)
})
