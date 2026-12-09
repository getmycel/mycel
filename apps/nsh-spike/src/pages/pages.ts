// The workspace's pages: the tree, and the page open in the editor.
//
// A page opens read-only. Once the editor shows it, Rust checks that the
// editor's document writes back as no change (`Pages.check`): only then do
// edits go to the page, so nothing the editor can't show is written away.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { ref, shallowRef } from "nsh-vue"
import { Pages, type Page } from "mycel-native"

/** The engine pages compile in: their own, so a file document's files stay in engine 1. */
export const PAGE_ENGINE = 2

/** Edits are written this long after typing stops (each write is a Yjs update). */
const WRITE_DELAY = 300

/** What the window does when a page is written or opened. */
export interface PagesOptions {
  /** The page index changed (a page was written: its title and time follow). */
  changed?(): void
  /** The engine the page compiles in (asked for when a page opens); the window's own by default. */
  engine?(): number
}

export function usePages(options: PagesOptions = {}) {
  const page = shallowRef<Page | null>(null)
  /** The open page's Typst, for the preview. */
  const source = ref("")
  /** Why the open page is read-only (`"checking"` until checked), or `null` when edits are written. */
  const readOnly = ref<string | null>("checking")
  /** Bumped per page opened, so each gets an editor of its own (and its own undo). */
  const generation = ref(0)
  const error = ref<string | null>(null)
  let pending: { id: string; blocks: string } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  const attempt = <T>(run: () => T): T | undefined => {
    try {
      error.value = null
      return run()
    } catch (e) {
      error.value = String(e)
      return undefined
    }
  }

  /** Writes the edit waiting, if any. */
  const flush = () => {
    clearTimeout(timer)
    const edit = pending
    pending = undefined
    if (!edit) return
    attempt(() => {
      const typst = Pages.edit(edit.id, edit.blocks)
      if (page.value?.id === edit.id) source.value = typst
      options.changed?.()
    })
  }

  /** The page last asked for, while it opens; `null` once closed. */
  let wanted: string | null = null
  /** Opens run one after another, so the last one asked for gives the engine its files last. */
  let opening: Promise<void> = Promise.resolve()

  const close = () => {
    wanted = null
    flush()
    const open = page.value
    if (open) attempt(() => Pages.close(open.id))
    page.value = null
  }

  /**
   * Lets go of the open page without closing it in Rust: another owner has
   * opened the same page (Rust keeps one document per page, no count), so
   * closing it here would take it from them.
   */
  const forget = () => {
    wanted = null
    flush()
    page.value = null
  }

  const open = (id: string) => {
    close()
    wanted = id
    opening = opening.then(async () => {
      // Pressed past, or closed, before its turn came.
      if (wanted !== id) return
      try {
        error.value = null
        const opened = await Pages.open(id, options.engine?.() ?? PAGE_ENGINE)
        if (wanted !== id) {
          attempt(() => Pages.close(id))
          return
        }
        readOnly.value = "checking"
        source.value = opened.source
        page.value = opened
        generation.value++
      } catch (e) {
        if (wanted === id) error.value = String(e)
      }
    })
    return opening
  }

  /** The editor shows the page: may edits be written? */
  const ready = (blocks: string) => {
    const open = page.value
    if (!open) return
    try {
      readOnly.value = Pages.check(open.id, blocks)
    } catch (e) {
      readOnly.value = `the check failed: ${String(e)}`
    }
  }

  const edit = (blocks: string) => {
    const open = page.value
    if (!open || readOnly.value !== null) return
    pending = { id: open.id, blocks }
    clearTimeout(timer)
    timer = setTimeout(flush, WRITE_DELAY)
  }

  return { page, source, readOnly, generation, error, open, close, ready, edit, flush, forget }
}

export type PagesState = ReturnType<typeof usePages>
