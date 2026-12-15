// The workspace's pages: the tree, and the page open in the editor.
//
// A page opens read-only. Once the editor shows it, Rust checks that the
// editor's document writes back as no change (`Pages.check`): only then do
// edits go to the page, so nothing the editor can't show is written away.
//
// The page's document attributes (its template and the default template's
// options) are kept apart from its blocks, as main's store keeps them in the
// page's `attrs` map (`DocAttrsSync`): an edit whose attributes changed writes
// them first (`writePageAttrs`), then the blocks, whose Typst then has them.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { ref, shallowRef } from "nsh-vue"
import { Pages, type Page } from "mycel-native"
import { changedDocAttrs, docAttrsOf, type DocAttrs } from "../editor/frontmatter/docAttr"
import { isNotNative } from "../native/not-native"
import { writePageAttrs } from "../native/workspace"

/** The engine pages compile in: their own, so a file document's files stay in engine 1. */
export const PAGE_ENGINE = 2

/** Edits are written this long after typing stops (each write is a Yjs update). */
const WRITE_DELAY = 300

/** A page another device changed opens again once typing has paused this long. */
const RELOAD_IDLE = 2000

/** What the window does when a page is written or opened. */
export interface PagesOptions {
  /** The page index changed (a page was written: its title and time follow). */
  changed?(): void
  /** The engine the page compiles in (asked for when a page opens); the window's own by default. */
  engine?(): number
  /** How long typing must pause before a page another device changed opens again (ms); `RELOAD_IDLE` by default. */
  reloadIdle?: number
}

/** The calls into Rust a page makes (a test gives fakes). */
export interface PagesIo {
  open(id: string, engineId: number): Promise<Page>
  check(id: string, blocks: string): string | null
  edit(id: string, blocks: string): string
  close(id: string): void
  /** Writes changed document attributes (`null` removes one); see `writePageAttrs`. */
  writeAttrs(id: string, attrs: DocAttrs): Promise<void>
}

const NATIVE_IO: PagesIo = {
  open: (id, engineId) => Pages.open(id, engineId),
  check: (id, blocks) => Pages.check(id, blocks),
  edit: (id, blocks) => Pages.edit(id, blocks),
  close: (id) => Pages.close(id),
  writeAttrs: (id, attrs) => writePageAttrs(id, attrs),
}

/** Said once per app run: document attributes aren't written until Rust can. */
let attrsUnsaved = false

/** The document attributes of the editor's document JSON `blocks` (none when it doesn't parse). */
function attrsOfBlocks(blocks: string): DocAttrs {
  try {
    return docAttrsOf(JSON.parse(blocks) as { attrs?: Record<string, unknown> })
  } catch {
    return {}
  }
}

export function usePages(options: PagesOptions = {}, io: PagesIo = NATIVE_IO) {
  const page = shallowRef<Page | null>(null)
  /** The open page's Typst, for the preview. */
  const source = ref("")
  /** The open page's document attributes, for the preview: its Typst doesn't carry `defaultTemplateArgs`. */
  const attrs = shallowRef<DocAttrs>({})
  /** Why the open page is read-only (`"checking"` until checked), or `null` when edits are written. */
  const readOnly = ref<string | null>("checking")
  /** Bumped per page opened, so each gets an editor of its own (and its own undo). */
  const generation = ref(0)
  const error = ref<string | null>(null)
  let pending: { id: string; blocks: string } | undefined
  /** The document attributes the open page has in Rust, as last read or written. */
  let savedAttrs: { id: string; attrs: DocAttrs } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  /** When the user last edited (ms since the epoch). */
  let lastEdit = 0
  let reloadTimer: ReturnType<typeof setTimeout> | undefined

  const attempt = <T>(run: () => T): T | undefined => {
    try {
      error.value = null
      return run()
    } catch (e) {
      error.value = String(e)
      return undefined
    }
  }

  /**
   * Writes the document attributes of `blocks` that page `id` doesn't have
   * yet, before its blocks, so the Typst the blocks' write gives has them.
   * Until Rust can write them (`NotNative`) they stay in the editor only.
   */
  const writeAttrs = (id: string, blocks: string) => {
    const was = savedAttrs?.id === id ? savedAttrs.attrs : {}
    const next = attrsOfBlocks(blocks)
    const changed = changedDocAttrs(was, next)
    if (!changed) return
    savedAttrs = { id, attrs: next }
    let written: Promise<void>
    try {
      written = io.writeAttrs(id, changed)
    } catch (e) {
      written = Promise.reject(e)
    }
    written.catch((e: unknown) => {
      if (isNotNative(e)) {
        if (!attrsUnsaved) console.warn("the template and its options stay in the editor until Rust writes them:", String(e))
        attrsUnsaved = true
        return
      }
      // Not written: the next edit tries again.
      if (savedAttrs?.id === id) savedAttrs = { id, attrs: was }
      error.value = `The template couldn't be saved: ${String(e)}`
    })
  }

  /** Writes the edit waiting, if any. */
  const flush = () => {
    clearTimeout(timer)
    const edit = pending
    pending = undefined
    if (!edit) return
    writeAttrs(edit.id, edit.blocks)
    attempt(() => {
      const typst = io.edit(edit.id, edit.blocks)
      if (page.value?.id === edit.id) {
        source.value = typst
        attrs.value = attrsOfBlocks(edit.blocks)
      }
      options.changed?.()
    })
  }

  /** The page last asked for, while it opens; `null` once closed. */
  let wanted: string | null = null
  /** Whether a page asked for is still opening (reactive): the window shows no page meanwhile, and says so only once it is done. */
  const loading = ref(false)
  /** Opens run one after another, so the last one asked for gives the engine its files last. */
  let opening: Promise<void> = Promise.resolve()

  const close = () => {
    wanted = null
    loading.value = false
    flush()
    const open = page.value
    if (open) attempt(() => io.close(open.id))
    page.value = null
  }

  /**
   * Lets go of the open page without closing it in Rust: another owner has
   * opened the same page (Rust keeps one document per page, no count), so
   * closing it here would take it from them.
   */
  const forget = () => {
    wanted = null
    loading.value = false
    flush()
    page.value = null
  }

  const open = (id: string) => {
    close()
    return load(id, false)
  }

  /**
   * Opens the open page `id` again where it is: its editor stays on screen,
   * taking no edits, until the new one is ready, so nothing else shows in
   * between (`open` would show no page for a moment).
   */
  const reopen = (id: string) => {
    flush()
    readOnly.value = "checking"
    return load(id, true)
  }

  /** Opens page `id` in turn; `shown`: it is open in Rust now, and closed there first. */
  const load = (id: string, shown: boolean) => {
    wanted = id
    loading.value = true
    opening = opening.then(async () => {
      // Pressed past, or closed, before its turn came.
      if (wanted !== id) return
      try {
        error.value = null
        if (shown) io.close(id)
        const opened = await io.open(id, options.engine?.() ?? PAGE_ENGINE)
        if (wanted !== id) {
          attempt(() => io.close(id))
          return
        }
        readOnly.value = "checking"
        source.value = opened.source
        savedAttrs = { id, attrs: attrsOfBlocks(opened.blocks) }
        attrs.value = savedAttrs.attrs
        page.value = opened
        generation.value++
      } catch (e) {
        if (wanted === id) error.value = String(e)
      } finally {
        if (wanted === id) loading.value = false
      }
    })
    return opening
  }

  /** The editor shows the page: may edits be written? */
  const ready = (blocks: string) => {
    const open = page.value
    if (!open) return
    try {
      readOnly.value = io.check(open.id, blocks)
    } catch (e) {
      readOnly.value = `the check failed: ${String(e)}`
    }
  }

  const edit = (blocks: string) => {
    const open = page.value
    if (!open || readOnly.value !== null) return
    lastEdit = Date.now()
    pending = { id: open.id, blocks }
    clearTimeout(timer)
    timer = setTimeout(flush, WRITE_DELAY)
  }

  /**
   * Another device changed page `id`. The editor goes on from what it shows
   * (its edits still merge), and the open page is opened again once the user
   * has paused, so it shows both.
   */
  const remoteChanged = (id: string) => {
    if (page.value?.id !== id) return
    const idle = options.reloadIdle ?? RELOAD_IDLE
    clearTimeout(reloadTimer)
    reloadTimer = setTimeout(
      () => {
        if (page.value?.id !== id) return
        if (Date.now() - lastEdit < idle) remoteChanged(id)
        else void reopen(id)
      },
      Math.max(0, lastEdit + idle - Date.now()),
    )
  }

  return { page, source, attrs, readOnly, generation, error, loading, open, close, ready, edit, flush, forget, remoteChanged }
}

export type PagesState = ReturnType<typeof usePages>
