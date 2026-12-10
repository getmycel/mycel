// Two panes showing one page: an edit made in one is carried to the other.
// Rust keeps one document per page, so each pane's editor writes the whole
// document (`write`), and the other pane's editor is told the new blocks
// through its bridge (`setBlocks`, which must not report them back as a
// change). An editor without `setBlocks` leaves the other pane as it was
// until the page is opened again.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { layout, type PaneKey } from "../shell/layout"
import { editorBridge } from "./editor-bridge"
import { otherPane, pageIn } from "./panes"

/** The blocks last handed to each pane's editor from the other one: an echo of them is not an edit. */
const echoes: Partial<Record<PaneKey, string>> = {}

/**
 * Pane `from`'s editor changed to `blocks`: `write` stores them and the other
 * pane (while it shows the same page) is given them too. Returns whether it
 * was an edit (not an echo of what the other pane sent).
 */
export function relayEdit(from: PaneKey, blocks: string, write: (blocks: string) => void): boolean {
  // An echo is the very next change after `setBlocks`: one that doesn't arrive (the blocks
  // were already there) must not swallow a later edit that happens to be equal.
  const echo = echoes[from]
  echoes[from] = undefined
  if (echo === blocks) return false
  write(blocks)
  const to = otherPane(from)
  const page = pageIn(from)
  if (layout.value.split && page !== null && pageIn(to) === page) {
    const bridge = editorBridge(to)
    if (bridge?.setBlocks) {
      echoes[to] = blocks
      bridge.setBlocks(blocks)
    }
  }
  return true
}
