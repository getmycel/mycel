// `toggle-source` (Ctrl/⌘+Alt+S, View menu, palette): source mode on or off in
// the focused pane. Registered once however many panes hold it, for as long
// as one of them lives.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { onUnmounted } from "nsh-vue"
import { register } from "../shell/commands"
import { layout } from "../shell/layout"
import { sourceModeOf } from "./sourceMode"

let holders = 0
let remove: (() => void) | undefined

const focusedMode = () => sourceModeOf(layout.value.focused)

/** Keeps `toggle-source` registered while the calling component lives. */
export function useSourceCommand(): void {
  if (holders++ === 0) {
    remove = register(
      "toggle-source",
      () => focusedMode().toggle(),
      () => focusedMode().open.value || focusedMode().available.value,
      () => focusedMode().open.value,
    )
  }
  onUnmounted(() => {
    if (--holders > 0) return
    remove?.()
    remove = undefined
  })
}
