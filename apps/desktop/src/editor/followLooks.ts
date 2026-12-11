// Keeps an editor's looks (`looks.ts`) on its pane's last compile: after each
// compile that made a document, the crops and problems are worked out again
// and put in the editor's context, where the atoms' node views and the
// problem messages (`blockProblems.ts`) read them. A compile that failed
// brings its problems (its errors reach the editor) and leaves the last
// crops; a compile of text the editor no longer holds leaves everything.
// A new column width (`EditorContext.column`) lays the last compile's
// rendered blocks out again at it (`oneColumn.ts`). The crops are drawn for
// the theme on screen (light ink in a dark one), so a change of light and
// dark draws them again.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichEditorSession } from "nsh/base"
import { watch } from "nsh-vue"
import { pixelRatio } from "nsh"
import type { PageSize } from "../native/engine"
import type { EditorContext } from "./editorContext"
import { computeLooks, computeProblems, cropDensity, cropPixels, engineLooksPort, layoutCache, type CompileIssue, type LooksPort } from "./looks"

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
  /** The theme on screen is dark: crops are drawn as light ink. */
  dark: boolean
}

/** The pixel width to draw pages of `sizes` at for crops, `density` pixels per point. */
export function cropPageWidth(sizes: readonly PageSize[], density?: number): number {
  return cropPixels(Math.max(...sizes.map((size) => size.width)), density)
}

/**
 * Follows `compiled` for `editor` until the returned stop. `port` makes the
 * engine's calls for an engine and a page width (the engine's own by default).
 */
export function followLooks(
  editor: RichEditorSession,
  context: EditorContext,
  compiled: () => CompiledState | null,
  port: (engine: number, width: number, dark: boolean) => LooksPort = engineLooksPort,
): () => void {
  let runs = 0
  let cache = layoutCache()
  let cacheDark = false
  return watch(
    () => [compiled(), context.column.value, context.zoom.value] as const,
    async ([state, column, zoom]) => {
      if (!state) return
      const run = ++runs
      if (!state.ok || !state.pageSizes?.length) {
        // No pages to cut from (or none of this text): only where its problems are.
        const problems = await computeProblems(port(state.engine, 0, state.dark), editor.getJSON(), state.source, state.issues)
        if (run !== runs || !problems) return
        context.looks.value = { ...context.looks.value, problems }
        return
      }
      // The one-column crops were drawn for the other theme: lay out again.
      if (state.dark !== cacheDark) {
        cache = layoutCache()
        cacheDark = state.dark
      }
      // Drawn as sharp as the screen shows them at this zoom.
      const density = cropDensity(zoom, pixelRatio())
      const looks = await computeLooks(
        port(state.engine, cropPageWidth(state.pageSizes, density), state.dark),
        editor.getJSON(),
        state.source,
        state.issues,
        state.pageSizes,
        state.pages,
        { column, cache, density },
      )
      if (run !== runs || !looks) return
      context.looks.value = looks
    },
    { immediate: true },
  )
}
