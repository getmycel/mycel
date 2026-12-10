// One editor's heading looks (`headingLook.ts`) kept on its document: the
// looks of the last compile placed on the headings their paths name, as the
// editor's heading styles, and each heading's number where the content layer
// draws it. The number is measured where it is drawn and a spacer that wide
// goes before the heading's text, so the text moves aside as Typst's does.
// Under the workspace's "Mycel's own look" (`editorLook.ts`) the numbers stay
// and the template's styles go.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { TextStyle } from "nsh"
import type { RichEditorSession } from "nsh/base"
import { computed, shallowRef, watch, type Ref } from "nsh-vue"
import { loadDocumentFont } from "./documentFonts"
import type { EditorContext } from "./editorContext"
import { editorLook, looksFor } from "./editorLook"
import { HEADING_LOOK_KEY, headingNodeStyles, numberSpacers, placeHeadings } from "./headingLook"

type Rect = { x: number; y: number; width: number; height: number }

/** A heading's number as the content layer draws it. */
export interface ShownNumber {
  /** Where its heading starts: its key, and its measured width's. */
  from: number
  number: string
  /** Its level's classes in the editor. */
  className: string
  /** Its heading's look, `null` for the editor's own. */
  style: TextStyle | null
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
  const placed = computed(() => (tick.value, placeHeadings(editor.getJSON(), looksFor(context.looks.value.headings, editorLook()), context.zoom.value)))
  /** The editor's node styles for its headings, the same object while they stay the same. */
  let stylesKey = ""
  let lastStyles: Record<string, TextStyle> = {}
  const nodeStyles = computed(() => {
    const next = headingNodeStyles(placed.value)
    const key = JSON.stringify(next)
    if (key !== stylesKey) {
      stylesKey = key
      lastStyles = next
    }
    return lastStyles
  })
  // The families the looks name, from the engines' fonts when the system lacks them.
  watch(nodeStyles, (styles) => {
    for (const style of Object.values(styles)) if (style.fontFamily) void loadDocumentFont(style.fontFamily)
  })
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
    [placed, widths],
    ([now, measuredWidths]) => {
      const spacers = numberSpacers(now, measuredWidths, context.zoom.value)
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
        const style = nodeStyles.value[`heading[level=${heading.level}]`] ?? null
        return [{ from: heading.from, number: heading.number, className: levelClass(heading.level), style, left: block.x, top: line.y }]
      } catch {
        // The document changed under the looks: they come again with the next compile.
        return []
      }
    })
  })

  return { numbers, measured, nodeStyles }
}
