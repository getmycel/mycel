// Opening a source atom's field from the editor's keyboard: Enter on a
// selected math, Typst or call atom asks its node view to open (main's
// `openSelectedSource`). The editor's key plugin asks; the node view at that
// position, selected in the focused editor, answers.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { RichEditorPlugin, type RichEditorSession } from "nsh/base"
import { shallowRef } from "nsh-vue"

/** The node types `SourceAtom` shows. */
export const SOURCE_ATOMS = new Set(["mathBlock", "mathInline", "rawTypst", "rawInline", "functionCall", "image"])

/**
 * The last request to open a field: the atom's position, a count so the same
 * position can ask again, and whether a press asked (the editor need not have
 * the keyboard then). The node view that opens takes it (`takeOpenRequest`),
 * so one made before that view exists (a call just turned into raw Typst)
 * waits for it.
 */
export const openRequest = shallowRef<{ pos: number; count: number; pressed: boolean } | null>(null)

/** Asks the source atom at `pos` to open its field (`pressed`: a press asked, not Enter). */
export function requestOpen(pos: number, pressed = false): void {
  openRequest.value = { pos, count: (openRequest.value?.count ?? 0) + 1, pressed }
}

/** The request was answered: no later view opens for it. */
export function takeOpenRequest(): void {
  openRequest.value = null
}

/** Whether `editor`'s selection is a source atom as a whole: where Enter opens it. */
export function sourceAtomSelected(editor: RichEditorSession): number | null {
  const { type, anchor } = editor.selection
  if (type !== "node" || anchor === undefined) return null
  const node = editor.nodeAt(anchor)
  return node && SOURCE_ATOMS.has(node.type) ? anchor : null
}

/** The plugin taking Enter while a source atom is selected (it opens the atom); `attach` it to its editor. */
export function createAtomKeys(): { plugin: RichEditorPlugin; attach(editor: RichEditorSession): void } {
  let editor: RichEditorSession | null = null
  const plugin = new RichEditorPlugin("mycelAtomKeys").captureKeys(["Enter"], () => {
    const pos = editor && sourceAtomSelected(editor)
    if (pos !== null && pos !== undefined) requestOpen(pos)
  })
  const follow = () => {
    plugin.capturing = editor !== null && sourceAtomSelected(editor) !== null
  }
  return {
    plugin,
    attach(next) {
      editor = next
      for (const event of ["transaction", "selectionUpdate"]) next.on(event, follow)
      follow()
    },
  }
}
