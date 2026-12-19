// The rail's Files tab of each pane: its page's files, read again when the
// page opens or reopens, or when a rail adds or deletes files. A read that
// finishes after a newer one started is dropped.
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { shallowRef, watch } from "nsh-vue"
import type { PaneKey } from "../shell/layout"
import { loadPageFiles, type PageFileEntry } from "./pageFiles"

/** What the panes' file lists follow. */
export interface PaneFilesInputs {
  /** The page whose files pane `key`'s rail lists, `null` for none. */
  pageOf(key: PaneKey): string | null
  /** A count that changes when pane `key`'s page opens again (`usePages`' `generation`). */
  generation(key: PaneKey): number
}

export function usePaneFiles(inputs: PaneFilesInputs, load: (id: string | null) => Promise<readonly PageFileEntry[]> = loadPageFiles) {
  const files = { a: shallowRef<readonly PageFileEntry[]>([]), b: shallowRef<readonly PageFileEntry[]>([]) }
  const reads = { a: 0, b: 0 }
  function read(key: PaneKey, id: string | null) {
    const at = ++reads[key]
    void load(id).then((list) => {
      if (reads[key] === at) files[key].value = list
    })
  }
  watch([() => inputs.pageOf("a"), () => inputs.generation("a")], ([id]) => read("a", id), { immediate: true })
  watch([() => inputs.pageOf("b"), () => inputs.generation("b")], ([id]) => read("b", id), { immediate: true })
  /** A rail added or deleted files: both panes list them again (the second may mirror the first's page). */
  const reload = () => {
    read("a", inputs.pageOf("a"))
    read("b", inputs.pageOf("b"))
  }
  return { filesA: files.a, filesB: files.b, reload }
}
