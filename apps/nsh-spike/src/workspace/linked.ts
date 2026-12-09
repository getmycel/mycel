// Open files as pages: which one has unsaved changes, and saving it back to
// its file. An open file is a workspace page linked to its path; its edits go
// into the page as for any page, and Save writes the page's Typst to the file
// (refused, with a word, when the file changed on disk since Mycel read or
// wrote it). Only the page the window shows has a known state.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { ref, watch } from "nsh-vue"
import { linkOf, saveFile } from "../native/files"
import { PAGE_ENGINE, type PagesState } from "../pages/pages"
import type { WorkspaceStore } from "./store"
import { nameOf } from "./tree"

export function useLinkedFiles(pages: PagesState, store: WorkspaceStore) {
  /** The Typst each open file page had as last read from or written to its file. */
  const saved = ref<Record<string, string>>({})

  // The first time a file's page shows, its link says what the file holds (edits
  // left unsaved before a restart stay unsaved); without one, what it shows.
  watch(
    () => pages.page.value?.id ?? null,
    async (id) => {
      if (id === null || !store.get(id)?.file || saved.value[id] !== undefined) return
      const link = await linkOf(id).catch(() => null)
      if (saved.value[id] === undefined) saved.value = { ...saved.value, [id]: link?.saved ?? pages.source.value }
    },
    { immediate: true },
  )

  /** Whether open file page `id` differs from its file. */
  const dirty = (id: string): boolean => {
    const base = saved.value[id]
    return pages.page.value?.id === id && base !== undefined && pages.source.value !== base
  }

  /** Writes page `id` to its file; says why when it can't. */
  async function save(id: string, force = false): Promise<boolean> {
    const file = store.get(id)?.file
    if (!file || pages.page.value?.id !== id) return false
    pages.flush()
    const text = pages.source.value
    try {
      if ((await saveFile(file, text, force, PAGE_ENGINE)) === "changed") {
        store.say(`${nameOf(file)} changed on disk since Mycel read it; nothing was written`)
        return false
      }
    } catch (error) {
      store.say(`Couldn't save ${nameOf(file)}: ${String(error)}`)
      return false
    }
    saved.value = { ...saved.value, [id]: text }
    store.say(`Saved ${nameOf(file)}`)
    return true
  }

  return { dirty, save }
}
