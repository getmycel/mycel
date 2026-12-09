// Keeps an editor's looks (`looks.ts`) on its pane's last compile: after each
// compile that made a document, the crops and problems are worked out again
// and put in the editor's context, where the atoms' node views read them,
// and the problems of the other blocks go on them as decorations. A compile
// that failed, or of text the editor no longer holds, leaves the last ones.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichEditorSession } from "nsh/base"
import { watch } from "nsh-vue"
import type { PageSize } from "../native/engine"
import type { EditorContext } from "./editorContext"
import { CROP_PIXELS_PER_PT, computeLooks, engineLooksPort, problemDecorations, type CompileIssue, type LooksPort } from "./looks"

/** The decorations' plugin (`schema.ts: DECORATION_KEYS`). */
export const DIAGNOSTICS_KEY = "mycelDiagnostics"

/** The widest page image crops are cut from, in pixels. */
const MAX_PAGE_PIXELS = 2400

/** What a pane's last compile was. */
export interface CompiledState {
  /** The source it read. */
  source: string
  /** It made a document. */
  ok: boolean
  issues: readonly CompileIssue[]
  /** Its pages as images (the preview's). */
  pages: readonly string[]
  /** Its pages' sizes in points; `null` until the engine says. */
  pageSizes: readonly PageSize[] | null
  /** The engine it ran in. */
  engine: number
}

/** The pixel width to draw pages of `sizes` at for crops. */
export function cropPageWidth(sizes: readonly PageSize[]): number {
  const widest = Math.max(...sizes.map((size) => size.width))
  return Math.min(Math.round(widest * CROP_PIXELS_PER_PT), MAX_PAGE_PIXELS)
}

/**
 * Follows `compiled` for `editor` until the returned stop. `port` makes the
 * engine's calls for an engine and a page width (the engine's own by default).
 */
export function followLooks(
  editor: RichEditorSession,
  context: EditorContext,
  compiled: () => CompiledState | null,
  port: (engine: number, width: number) => LooksPort = engineLooksPort,
): () => void {
  let runs = 0
  // Set only when they change: a new set draws the blocks again (and moved the view's scroll).
  let shownKey = "[]"
  return watch(compiled, async (state) => {
    if (!state?.ok || !state.pageSizes?.length) return
    const run = ++runs
    const looks = await computeLooks(port(state.engine, cropPageWidth(state.pageSizes)), editor.getJSON(), state.source, state.issues, state.pageSizes, state.pages)
    if (run !== runs || !looks) return
    context.looks.value = looks
    const decorations = problemDecorations(looks)
    const key = JSON.stringify(decorations)
    if (key === shownKey) return
    shownKey = key
    editor.setDecorations(DIAGNOSTICS_KEY, decorations)
  }, { immediate: true })
}
