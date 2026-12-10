// The pages that link to the open page ("Linked from N pages"): read from the
// workspace index when the page changes and again when the index does.
// A build without the index call (`linkedFrom` not native yet) lists nothing.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { shallowRef, watch } from "nsh-vue"
import { isNotNative } from "../../native/not-native"
import { linkedFrom, type PageMeta } from "../../native/workspace"
import { workspacePages } from "./pages"

/** "Linked from 1 page" / "Linked from 3 pages". */
export const backlinksTitle = (count: number): string => `Linked from ${count === 1 ? "1 page" : `${count} pages`}`

/** The pages linking to the page `pageId()` names (reactive); `load` is the index call. */
export function createBacklinks(pageId: () => string | null, load: (id: string) => Promise<PageMeta[]> = linkedFrom) {
  const pages = shallowRef<readonly PageMeta[]>([])
  let turn = 0

  async function reload() {
    const id = pageId()
    const mine = ++turn
    if (!id) {
      pages.value = []
      return
    }
    try {
      const found = await load(id)
      if (mine === turn) pages.value = found.filter((p) => p.id !== id)
    } catch (error) {
      if (mine !== turn) return
      pages.value = []
      if (!isNotNative(error)) console.warn("couldn't read the pages linking here:", error)
    }
  }

  // The index changing (a page edited, renamed, deleted) is the workspace's page list changing.
  watch([pageId, () => workspacePages()], () => void reload(), { immediate: true })
  return { pages, reload }
}
