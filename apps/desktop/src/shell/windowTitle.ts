// The window's title (main's `useDesktop.ts: setWindowTitle`): the page shown,
// a dot while its file has unsaved changes, then the app; the app alone with
// nothing shown. It names the window in the title bar, the taskbar and the
// window switcher, and to assistive technologies.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { watchEffect } from "nsh-vue"
import { currentWindow, type WindowRef } from "nsh/desktop"

/** The title for a window showing `title` (`null`: nothing shown), `dirty` while it has unsaved changes. */
export function windowTitle(title: string | null, dirty: boolean): string {
  if (title === null) return "Mycel"
  return `${title || "Untitled"}${dirty ? " •" : ""} — Mycel`
}

/**
 * Keeps the calling component's window titled after what `shown` reads, for
 * as long as the component lives. Call it while rendering (in setup).
 */
export function useWindowTitle(shown: () => { title: string | null; dirty: boolean }): void {
  let win: WindowRef | null = null
  try {
    win = currentWindow()
  } catch (error) {
    console.warn(`no window to title: ${String(error)}`)
    return
  }
  const own = win
  watchEffect(() => {
    const { title, dirty } = shown()
    own.set({ title: windowTitle(title, dirty) })
  })
}
