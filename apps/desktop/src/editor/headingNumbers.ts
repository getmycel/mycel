// One editor's heading numbers (`headingLook.ts`) kept on its document: the
// looks of the last compile placed on the headings their paths name, and each
// heading's number where the content layer draws it. The number is measured
// where it is drawn and a spacer that wide goes before the heading's text, so
// the text moves aside as Typst's does.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichEditorSession } from "nsh/base"
import { computed, shallowRef, watch, type Ref } from "nsh-vue"
import type { EditorContext } from "./editorContext"
import { HEADING_LOOK_KEY, numberSpacers, placeHeadings } from "./headingLook"

type Rect = { x: number; y: number; width: number; height: number }

/** A heading's number as the content layer draws it. */
export interface ShownNumber {
  /** Where its heading starts: its key, and its measured width's. */
  from: number
  number: string
  /** Its level's classes in the editor. */
  className: string
  /** Its place in the content box. */
  left: number
  top: number
}

/**
 * Follows `context`'s looks on `editor`. `tick` moves with each change and
 * `layout` with each layout of the document, after which places are read again.
 */
export function useHeadingNumbers(
  editor: RichEditorSession,
  context: EditorContext,
  tick: Ref<number>,
  layout: Ref<number>,
  levelClass: (level: number) => string,
) {
  const placed = computed(() => (tick.value, placeHeadings(editor.getJSON(), context.looks.value.headings)))
  /** The numbers' drawn widths, by their heading's position. */
  const widths = shallowRef<ReadonlyMap<number, number>>(new Map())

  /** The number of the heading at `from` was drawn `width` points wide. */
  function measured(from: number, width: number) {
    const rounded = Math.round(width * 10) / 10
    if (widths.value.get(from) === rounded) return
    widths.value = new Map(widths.value).set(from, rounded)
  }

  // Set only when they change: a new set draws every decorated block again.
  let spacersKey = "[]"
  watch(
    [placed, widths, () => context.zoom.value],
    ([now, measuredWidths, zoom]) => {
      const spacers = numberSpacers(now, measuredWidths, zoom)
      const key = JSON.stringify(spacers)
      if (key === spacersKey) return
      spacersKey = key
      editor.setDecorations(HEADING_LOOK_KEY, spacers)
    },
    { immediate: true },
  )

  const numbers = computed<ShownNumber[]>(() => {
    layout.value
    return placed.value.flatMap((heading) => {
      if (!heading.number) return []
      try {
        const block = editor.nodeRect(heading.from) as Rect | null
        const line = editor.coordsAtPos(heading.from + 1) as Rect | null
        if (!block || !line) return []
        return [{ from: heading.from, number: heading.number, className: levelClass(heading.level), left: block.x, top: line.y }]
      } catch {
        // The document changed under the looks: they come again with the next compile.
        return []
      }
    })
  })

  return { numbers, measured }
}
