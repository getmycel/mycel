// The commands this lane owns: `show-caret` (centre the editor's caret in the
// focused pane's preview) and `open-to-side` (the focused pane's page in the
// other pane). Call it once, from the window's component: `open-to-side` is
// registered once the shell has mounted, because the shell holds a stand-in
// that opens the second pane, and a later registration replaces an earlier one.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { onMounted, onUnmounted } from "nsh-vue"
import { editorBridge } from "./editor-bridge"
import { openToSide, pageIn } from "./panes"
import { register, useCommand } from "../shell/commands"
import { focusedPreview } from "../preview/registry"
import { layout } from "../shell/layout"

export function usePaneCommands(options: { pageOf?: () => string | null } = {}): void {
  const pageOf = options.pageOf ?? (() => pageIn(layout.value.focused))
  useCommand(
    "show-caret",
    () => focusedPreview()?.jumps.showCaret(true),
    () => editorBridge(layout.value.focused) !== null,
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
