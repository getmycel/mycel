// The room between the document's blocks. A paragraph's node classes can't
// give it: they reach every paragraph, a table cell's and a list item's too.
// So each top-level block after the first gets a node decoration with its
// top margin. NSH maps decorations through the edits after, so they are set
// again only when the blocks change (at once when one is added or removed,
// after a pause in the typing otherwise) or the zoom does.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichDecoration, RichEditorSession, RichNodeJSON } from "nsh/base"
import { onUnmounted, watch, type Ref } from "nsh-vue"
import { topBlocks } from "./blocks"

/** The decorations' plugin (`schema.ts: DECORATION_KEYS`). */
export const BLOCK_GAP_KEY = "mycelBlockGap"
/** The room above a block at 100%, in points. */
export const BLOCK_GAP = 12
/** The room above a heading at 100%, in points: it belongs to what follows. */
export const HEADING_GAP = 24
/** How long the typing rests before the gaps are placed again. */
const SETTLE_MS = 150

/** The margin above each top-level block after the first, at `zoom`. */
export function gapDecorations(doc: RichNodeJSON, zoom: number): RichDecoration[] {
  return topBlocks(doc)
    .slice(1)
    .map((block) => {
      const gap = Math.round((block.node.type === "heading" ? HEADING_GAP : BLOCK_GAP) * zoom)
      return { from: block.from, to: block.to, kind: "node", attrs: { class: `mt-[${gap}px]` } }
    })
}

/** Keeps `editor`'s blocks apart; `tick` moves with each change. */
export function useBlockGap(editor: RichEditorSession, tick: Ref<number>, zoom: Ref<number>): void {
  let shownKey = ""
  let blockCount = -1
  let timer: ReturnType<typeof setTimeout> | undefined

  function place() {
    clearTimeout(timer)
    const doc = editor.getJSON()
    const decorations = gapDecorations(doc, zoom.value)
    blockCount = doc.content?.length ?? 0
    const key = JSON.stringify(decorations)
    if (key === shownKey) return
    shownKey = key
    editor.setDecorations(BLOCK_GAP_KEY, decorations)
  }

  watch(
    [tick, zoom],
    ([, nextZoom], before) => {
      const count = editor.getJSON().content?.length ?? 0
      // A block added or removed, or a new zoom, shows at once; the rest has moved with the edits.
      if (count !== blockCount || !before || before[1] !== nextZoom) return place()
      clearTimeout(timer)
      timer = setTimeout(place, SETTLE_MS)
    },
    { immediate: true },
  )
  onUnmounted(() => clearTimeout(timer))
}
