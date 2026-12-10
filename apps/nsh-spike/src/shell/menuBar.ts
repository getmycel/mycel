// Hiding the menu bar (Windows and Linux; macOS's is the system's), as main's
// `useMenuBar` and `menu.rs`'s `bar`: View > Hide Menu Bar or Ctrl+M hides it,
// remembered; while it is hidden Ctrl+M brings it back and the shortcuts of
// the menu's items keep working, because the registry binds them itself.
//
// `src/shell/AppHeader.vue` draws the bar unless `menuBarHidden()`. Alt alone
// showing it once is not here: `keymap` can't bind a modifier alone, and a
// view's `onKeyDown`/`onKeyUp`, which do hear Alt alone, hear nothing while a
// native input has the keyboard (both editors type through one), so it would
// work only outside every editor (PARITY "Menu bar hide, show, peek").
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { platform } from "nsh"
import { shallowRef } from "nsh-vue"
import { loadSetting, restoreMenuBar, setMenuBarHidden } from "../native/app"
import { register } from "./commands"

/** Where the choice is kept: the key `native/app.ts` writes. */
export const MENU_BAR_KEY = "mycel:menu-bar-hidden"

/** Whether this window can hide its menu bar: not on macOS. */
export const canHideMenuBar = (): boolean => platform.os !== "macos"

const hidden = shallowRef(false)

/** Whether the menu bar is hidden now (reactive). */
export const menuBarHidden = (): boolean => hidden.value

/** What the app tells the user when it hides the bar (main's notice). */
export const MENU_BAR_HIDDEN_NOTICE = "Menu bar hidden. Alt shows it once, Ctrl+M brings it back."

/** Hides or shows the bar and remembers it; a device that refuses to store it still shows the choice. */
export async function setMenuBar(visible: boolean): Promise<void> {
  hidden.value = !visible
  try {
    await setMenuBarHidden(!visible)
  } catch (error) {
    console.warn(`the menu bar's state couldn't be saved: ${String(error)}`)
  }
}

/**
 * Registers the command that flips the bar and restores how it was left last
 * time. Only one of the pair is registered at a time (Hide while it shows,
 * Show while it is hidden), so Ctrl+M has one owner; where the bar can't be
 * hidden nothing is registered and "Hide Menu Bar" stays dimmed. `onHidden`
 * runs after the user hides it. Returns the function that removes it all.
 */
export function startMenuBar(onHidden?: () => void): () => void {
  if (!canHideMenuBar()) return () => undefined
  let remove: () => void = () => undefined
  const apply = () => {
    remove()
    remove = hidden.value
      ? register("show-menu-bar", () => void setMenuBar(true).then(apply))
      : register("hide-menu-bar", () => {
          void setMenuBar(false).then(apply)
          onHidden?.()
        })
  }
  apply()
  loadSetting(MENU_BAR_KEY, false, (value): value is boolean => typeof value === "boolean")
    .then((was) => {
      if (!was) return
      hidden.value = true
      void restoreMenuBar()
      apply()
    })
    .catch(() => undefined)
  return () => remove()
}
