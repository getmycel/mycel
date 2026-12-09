// Close Window and Quit (File menu, Ctrl+W, Ctrl+Q): where the system has no
// menu item of its own (Windows and Linux) the UI runs them, through the
// unsaved-changes guard, as `menu.rs` and main's `useDesktop` do. The
// window's own close button and the platform's quit request go through the
// same guard. macOS keeps the system's items (⌘W, ⌘Q), which the guard also
// stands before.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { cleanup, platform } from "nsh"
import { Application, currentWindow } from "nsh/desktop"
import { register } from "../shell/commands"
import { guarded } from "./unsaved"

/** Closes the window, once nothing unsaved is lost or the user agrees. */
export const closeWindow = (): Promise<void> => guarded("Close", () => currentWindow().close())

/** Quits the app, once nothing unsaved is lost or the user agrees. */
export const quitApp = (): Promise<void> => guarded("Quit", () => Application.quit())

/**
 * Registers Close Window and Quit and makes the close button and the quit
 * request ask first. Call in the component of the window (it needs
 * `currentWindow()`); they go away with it. Where there is no window to close
 * (a browser, a phone) nothing happens.
 */
export function useWindowCommands(): void {
  if (!platform.desktop) return
  const stops: (() => void)[] = []
  if (platform.os !== "macos") {
    stops.push(register("close-window", closeWindow), register("quit", quitApp))
  }
  try {
    const win = currentWindow()
    win.set({ closeOnPress: false })
    stops.push(win.on("closePress", () => void closeWindow()))
    stops.push(Application.on("quitRequest", () => void quitApp()))
  } catch (error) {
    console.warn(`the window's close button can't ask first: ${String(error)}`)
  }
  cleanup(() => {
    for (const stop of stops) stop()
  })
}
