// The commands this lane owns: `show-caret` (centre the editor's caret in the
// focused pane's preview), `files` (the page's files: the rail's Files tab, or
// the system's file picker for a page with none) and `open-to-side` (the
// focused pane's page in the other pane). Call it once, from the window's
// component: `open-to-side` is registered once the shell has mounted, because
// the shell holds a stand-in that opens the second pane, and a later
// registration replaces an earlier one.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { onMounted, onUnmounted } from "nsh-vue"
import { notify } from "../dialogs/toasts"
import { pickFiles } from "../library/pick"
import { editorBridge } from "./editor-bridge"
import { addPageFiles, loadPageFiles } from "./pageFiles"
import { openToSide, pageIn } from "./panes"
import { register, useCommand } from "../shell/commands"
import { focusedPreview } from "../preview/registry"
import { layout, setViewMode } from "../shell/layout"
import { askForFiles } from "./rail"

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/**
 * "Files…" for page `page` (main's `PageView.vue: revealFiles`): a page without
 * files has no rail tab for them, so the system's file picker opens and the
 * files picked are added; a page with files brings the rail forward on Files
 * (the rail belongs to the editor side, which a preview-only pane hides).
 * `changed` is told after files were added, so the window lists them again.
 */
export async function revealFiles(key: "a" | "b", page: string, changed?: () => void): Promise<void> {
  // Asked now, not taken from a list the window may still be reading for a page that just opened.
  const files = await loadPageFiles(page)
  if (files.length > 0) {
    if (layout.value.panes[key].mode === "preview") setViewMode("split", key)
    askForFiles(key, page)
    return
  }
  try {
    const picked = await pickFiles("Files", [], true)
    if (!picked.length) return
    const added = await addPageFiles(page, picked, [])
    notify(added.length === 1 ? `Added ${added[0]}` : `Added ${plural(added.length, "file")}`)
  } catch (error) {
    notify(`Couldn't add the files: ${error instanceof Error ? error.message : String(error)}`, true)
  }
  changed?.()
}

export function usePaneCommands(options: { pageOf?: () => string | null; filesChanged?: () => void } = {}): void {
  const pageOf = options.pageOf ?? (() => pageIn(layout.value.focused))
  useCommand(
    "show-caret",
    () => focusedPreview()?.jumps.showCaret(true),
    () => editorBridge(layout.value.focused) !== null,
  )
  useCommand(
    "files",
    () => {
      const key = layout.value.focused
      const page = pageIn(key)
      if (page !== null) return revealFiles(key, page, options.filesChanged)
    },
    () => pageIn(layout.value.focused) !== null,
  )
  let remove: (() => void) | undefined
  onMounted(() => {
    remove = register(
      "open-to-side",
      () => openToSide(pageOf()),
      () => pageOf() !== null,
    )
  })
  onUnmounted(() => remove?.())
}
