// The last compile's problems on the ordinary blocks they point at (main's
// `diagnostics.ts`): a rule in the block's margin, and its messages below it.
// NSH's decorations draw no widget after a block, so the messages are drawn
// in the editor's content layer, under the block's box, and a node
// decoration leaves room for them there (`mb-[Npx]`, the height they were
// drawn at). Rendered blocks show their problems themselves (`SourceAtom.vue`).
//
// Problems come by position in the document they were found for. The rule
// and the room are decorations, which move with the edits after; the
// messages are placed by the block's path and drawn only while that path
// still starts where it did, so an edit before the block hides them until
// the next compile instead of showing them on another block.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichEditorSession } from "nsh/base"
import { computed, shallowRef, watch, type Ref } from "nsh-vue"
import { rangeAt } from "./blocks"
import type { EditorContext } from "./editorContext"
import { problemBlocks, problemDecorations, type BlockProblem, type ProblemBlock } from "./looks"

/** The decorations' plugin (`schema.ts: DECORATION_KEYS`). */
export const DIAGNOSTICS_KEY = "mycelDiagnostics"

type Rect = { x: number; y: number; width: number; height: number }

/** A block's messages as the content layer draws them. */
export interface ShownProblems {
  /** Where the block starts: its key, and its measured height's. */
  from: number
  list: readonly BlockProblem[]
  /** Its place and width in the content box. */
  left: number
  top: number
  width: number
}

/** "Error: …" or "Warning: …", as main words a block's message. */
export const problemLine = (problem: BlockProblem): string =>
  `${problem.severity === "error" ? "Error" : "Warning"}: ${problem.message}`

/** The blocks of `blocks` that still start where they did in `doc`. */
function current(editor: RichEditorSession, blocks: readonly ProblemBlock[]): ProblemBlock[] {
  const doc = editor.getJSON()
  return blocks.filter((block) => rangeAt(doc, block.path)?.from === block.from)
}

/**
 * Follows `context`'s problems on `editor`. `tick` moves with each change and
 * `layout` with each layout of the document, after which places are read again.
 */
export function useBlockProblems(editor: RichEditorSession, context: EditorContext, tick: Ref<number>, layout: Ref<number>) {
  const blocks = computed(() => problemBlocks(context.looks.value))
  /** The messages' drawn heights, by their block's position. */
  const heights = shallowRef<ReadonlyMap<number, number>>(new Map())

  /** The messages of the block at `from` were drawn `height` points tall. */
  function measured(from: number, height: number) {
    const rounded = Math.ceil(height)
    if (heights.value.get(from) === rounded) return
    heights.value = new Map(heights.value).set(from, rounded)
  }

  // Set only when they change: a new set draws every decorated block again, and
  // only from a compile of the document as it is (they move with edits after).
  let shownKey = "[]"
  watch(
    [blocks, heights],
    ([now, room]) => {
      const placed = current(editor, now)
      if (placed.length !== now.length) return
      const decorations = problemDecorations(placed, room)
      const key = JSON.stringify(decorations)
      if (key === shownKey) return
      shownKey = key
      editor.setDecorations(DIAGNOSTICS_KEY, decorations)
    },
    { immediate: true },
  )

  const shown = computed<ShownProblems[]>(() => {
    tick.value
    layout.value
    return current(editor, blocks.value).flatMap((block) => {
      try {
        const box = editor.nodeRect(block.from) as Rect | null
        if (!box) return []
        // Under the block's box, in the room its decoration leaves (none until measured).
        return [{ from: block.from, list: block.list, left: box.x, top: box.y + box.height, width: box.width }]
      } catch {
        // The document changed under the problems: they come again with the next compile.
        return []
      }
    })
  })

  return { shown, measured }
}
