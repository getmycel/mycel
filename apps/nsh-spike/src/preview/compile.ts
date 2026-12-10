// A pane's compile pipeline: the page's Typst compiled some time after it last
// changed, the last pages that compiled kept while a later version fails, and
// what the header and the preview say about it (errors, "Compiling…" once it
// has taken a moment, "showing the last version that compiled").
//
// One per pane, on that pane's engine. Rust draws the pages as PNGs at the
// pixel width they show at, so a changed width compiles again. A pane whose
// preview side is hidden has no width (0): nothing compiles until it shows.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { shallowRef } from "nsh-vue"
import { derived } from "./derived"
import type { Problem } from "../native/engine"
import type { CompileDetails, EnginePort } from "./port"
import { enginePort } from "./port"

/** How long after the last change the page compiles (the web app's render delay). */
export const COMPILE_DELAY = 150
/** How long a compile runs before the header says "Compiling…". */
export const COMPILING_AFTER = 300

export interface CompileOptions {
  /** The pane's engine (`allocateEngineId`). */
  engine: () => number
  /** The engine calls; the facade's by default. */
  port?: () => EnginePort
  delay?: number
  compilingAfter?: number
}

/** A compile problem as the preview lists it. */
export interface Issue {
  message: string
  error: boolean
  file: string | null
  start: number | null
  end: number | null
}

const issue = (problem: Problem): Issue => ({
  message: problem.message,
  error: problem.error,
  file: problem.file ?? null,
  start: problem.start ?? null,
  end: problem.end ?? null,
})

export type Compile = ReturnType<typeof createCompile>

export function createCompile(options: CompileOptions) {
  const port = options.port ?? enginePort
  const delay = options.delay ?? COMPILE_DELAY
  const compilingAfter = options.compilingAfter ?? COMPILING_AFTER

  /** The pages shown: the last compile that made a document. */
  const pages = shallowRef<readonly string[]>([])
  /** The pages shown before `pages`: each stays until its replacement has loaded (no white flash). */
  const previous = shallowRef<readonly string[]>([])
  /** The source the last finished compile read: `issues` point into it (byte offsets). */
  const compiled = shallowRef("")
  const issues = shallowRef<readonly Issue[]>([])
  const blocked = shallowRef<readonly string[]>([])
  const details = shallowRef<CompileDetails | null>(null)
  /** Whether the last compile made a document. */
  const ok = shallowRef(true)
  /** Whether any compile has finished (or failed): before that the preview says "Rendering…". */
  const settled = shallowRef(false)
  /** A compile has run for `compilingAfter` ms without finishing. */
  const compiling = shallowRef(false)
  /** The engine itself failed (not a document error): its message. */
  const failure = shallowRef<string | null>(null)

  const errors = derived(() => issues.value.filter((i) => i.error))
  /** The last document that compiled is on screen, not the current source. */
  const stale = derived(() => !ok.value && pages.value.length > 0)
  /** The files the last compile read, `null` while it had errors (whether files are used is then unknown). */
  const used = derived<ReadonlySet<string> | null>(() =>
    ok.value && !errors.value.length && details.value ? new Set(details.value.filesRead) : null,
  )

  let timer: ReturnType<typeof setTimeout> | undefined
  let compilingTimer: ReturnType<typeof setTimeout> | undefined
  let runs = 0
  let wanted: { source: string; width: number; defaultArgs: unknown } | null = null
  let disposed = false

  async function run(source: string, width: number, defaultArgs: unknown) {
    const id = ++runs
    clearTimeout(compilingTimer)
    compilingTimer = setTimeout(() => {
      if (id === runs) compiling.value = true
    }, compilingAfter)
    try {
      const out = await port().compile(options.engine(), source, width, defaultArgs)
      if (id !== runs || disposed) return
      if (out.ok) {
        previous.value = pages.value
        pages.value = out.pages
      }
      ok.value = out.ok
      compiled.value = source
      issues.value = out.problems.map(issue)
      blocked.value = out.blocked
      failure.value = null
      // What the compile knew besides its pages; the sizes stay while a failed one has none.
      const known = await port().details(options.engine())
      if (id !== runs || disposed) return
      if (known) details.value = known
    } catch (error) {
      if (id !== runs || disposed) return
      failure.value = String(error)
    } finally {
      if (id === runs) {
        clearTimeout(compilingTimer)
        compiling.value = false
        settled.value = true
      }
    }
  }

  function start() {
    clearTimeout(timer)
    if (!wanted || wanted.width <= 0) return
    const { source, width, defaultArgs } = wanted
    void run(source, width, defaultArgs)
  }

  return {
    pages,
    previous,
    issues,
    compiled,
    errors,
    blocked,
    details,
    ok,
    stale,
    settled,
    compiling,
    failure,
    used,
    /**
     * Compiles `source` drawn `width` pixels wide, `delay` ms from now (a newer
     * call replaces this one); a width of 0 only waits. `defaultArgs` are the
     * page's default-template options (`defaultTemplateArgs`), which its Typst
     * doesn't carry.
     */
    request(source: string, width: number, wait: number = delay, defaultArgs: unknown = null) {
      if (disposed) return
      wanted = { source, width, defaultArgs }
      clearTimeout(timer)
      if (width <= 0) return
      timer = setTimeout(start, wait)
    },
    /** Compiles what was last requested now. */
    flush: start,
    dispose() {
      disposed = true
      clearTimeout(timer)
      clearTimeout(compilingTimer)
      runs++
    },
  }
}

/** The font families a compile gave up finding (`CompileDetails.unresolved` lists them as `font <family>`). */
export const missingFonts = (unresolved: readonly string[]): string[] =>
  [...new Set(unresolved.filter((entry) => entry.startsWith("font ")).map((entry) => entry.slice(5).trim()).filter(Boolean))]

/** With the preview hidden (the pane in edit mode), how long after the last change the page compiles: main's `IDLE_RENDER_MS`. */
export const IDLE_COMPILE_DELAY = 1500
/** The pixel width a preview that was never shown compiles at: an A4 page's 595 points at 96 dpi and 2× (its crops are only cut from it). */
export const HIDDEN_PIXELS = 1600

/**
 * What a pane asks its compile for (main's `PageView.vue: render`). Shown,
 * the preview compiles at its width after the usual pause. Hidden, the
 * editor's rendered blocks still need the pages they are cut from, so the
 * page compiles at the width it was last shown at (or `HIDDEN_PIXELS`), but
 * only after a pause in the typing; in source mode the source editor shows
 * no rendered blocks, so it compiles as usual.
 */
export function compileAsk(shown: boolean, pixels: number, lastShown: number, sourceOpen: boolean): { width: number; wait: number | undefined } {
  if (shown) return { width: pixels, wait: undefined }
  const width = lastShown > 0 ? lastShown : HIDDEN_PIXELS
  return { width, wait: sourceOpen ? undefined : IDLE_COMPILE_DELAY }
}
