import { expect, test } from "nsh/test"
import { editorLook, loadEditorLook, looksFor, setEditorLook } from "./editorLook"

const LOOKS = {
  headings: [{ path: [0], text: "1 Intro", own: "Intro", style: { family: "DejaVu Sans Mono", size: 16.5, weight: 700, italic: false, color: "#1f4e9c" } }],
  bodySize: 11,
}

test("Mycel's own look keeps the template's numbers and drops its styles", () => {
  expect(looksFor(LOOKS, "template")).toBe(LOOKS)
  const own = looksFor(LOOKS, "mycel")
  expect(own.headings.map((h) => [h.text, h.own, h.style])).toEqual([["1 Intro", "Intro", null]])
  expect(own.bodySize).toBe(null)
})

test("the workspace's look is read once, and a look set meanwhile wins", async () => {
  let reads = 0
  const read = () => {
    reads++
    return new Promise<{ editorLook: "mycel" }>((resolve) => setTimeout(() => resolve({ editorLook: "mycel" }), 10))
  }
  const loading = loadEditorLook(read)
  setEditorLook("template")
  await loading
  await loadEditorLook(read)
  expect(reads).toBe(1)
  expect(editorLook()).toBe("template")
  setEditorLook("mycel")
  expect(editorLook()).toBe("mycel")
})
