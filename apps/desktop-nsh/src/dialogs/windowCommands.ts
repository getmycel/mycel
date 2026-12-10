// Close Window and Quit (File menu, Ctrl+W, Ctrl+Q): where the system has no
// menu item of its own (Windows and Linux) the UI runs them, through the
// unsaved-changes guard, as `menu.rs` and main's `useDesktop` do. The
// window's own close button and the platform's quit request go through the
// same guard. macOS keeps the system's items (⌘W, ⌘Q), which the guard also
// stands before.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { cleanup, platform } from "nsh"
import { Application, currentWindow, type WindowRef } from "nsh/desktop"
import { register } from "../shell/commands"
import { guarded } from "./unsaved"

/**
 * Closes `win`, once nothing unsaved is lost or the user agrees. The window is
 * the one a component read while rendering (`currentWindow()` throws later, in
 * a key's or a button's handler).
 */
export const closeWindow = (win: WindowRef): Promise<void> => guarded("Close", () => win.close())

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
  const system = platform.os === "macos"
  if (!system) stops.push(register("quit", quitApp))
  stops.push(Application.on("quitRequest", () => void quitApp()))
  try {
    const win = currentWindow()
    if (!system) stops.push(register("close-window", () => closeWindow(win)))
    win.set({ closeOnPress: false })
    stops.push(win.on("closePress", () => void closeWindow(win)))
  } catch (error) {
    console.warn(`the window's close button can't ask first: ${String(error)}`)
  }
  cleanup(() => {
    for (const stop of stops) stop()
  })
}
