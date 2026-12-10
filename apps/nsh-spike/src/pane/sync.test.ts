// Two panes on one page (`sync.ts`): an edit made in either is written once and
// handed to the other pane's editor, whose echo of it is not written again.
import { expect, test } from "nsh/test"
import { setSplit } from "../shell/layout"
import { registerEditorBridge, type EditorBridge } from "./editor-bridge"
import { showPage } from "./panes"
import { relayEdit } from "./sync"

/** An editor bridge that only takes blocks, as a mirrored pane's editor does. */
function takingBridge(taken: string[]): EditorBridge {
  const none = () => () => undefined
  return {
    blocks: () => taken.at(-1) ?? "",
    caret: () => null,
    onChange: none,
    onCaretMove: none,
    revealBlock: async () => false,
    scroll: () => ({ offset: 0, viewport: 0, content: 0 }),
    onScroll: none,
    places: async () => [],
    focus: () => undefined,
    scrollTo: () => undefined,
    setBlocks: (blocks) => void taken.push(blocks),
  }
}

test("an edit in either pane on one page is written once and reaches the other pane's editor", () => {
  setSplit(true)
  showPage("a", "p1")
  showPage("b", "p1")
  const inA: string[] = []
  const inB: string[] = []
  const stops = [registerEditorBridge("a", takingBridge(inA)), registerEditorBridge("b", takingBridge(inB))]
  const written: string[] = []
  const write = (blocks: string) => void written.push(blocks)

  // The second pane types: written once, handed to the first pane's editor.
  expect(relayEdit("b", "right", write)).toBe(true)
  expect(inA).toEqual(["right"])
  // The first editor reports the blocks it was given: an echo, not written again or sent back.
  expect(relayEdit("a", "right", write)).toBe(false)
  expect(inB).toEqual([])

  // Then the first pane types: written once, handed to the second.
  expect(relayEdit("a", "right left", write)).toBe(true)
  expect(inB).toEqual(["right left"])
  expect(relayEdit("b", "right left", write)).toBe(false)

  expect(written).toEqual(["right", "right left"])
  stops.forEach((stop) => stop())
})
