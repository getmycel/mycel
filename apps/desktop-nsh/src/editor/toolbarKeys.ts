// Alt+F10 to the bubble over the selection (main's `focusToolbar` and
// `useRovingToolbar.ts`): the keyboard walks the bubble's buttons, Left and
// Right (wrapping), Home and End; Enter or Space presses the one marked;
// Escape or Tab goes back to the text.
//
// The keyboard focus stays in the editor, as it does for the block menu: on
// Linux a button the app focuses doesn't take the arrows (nsh/base's Toolbar
// moves only on macOS and the web), and the editor's own key plugins never
// see Alt+F10 (the app's shortcuts and the menu bar take it first; see the
// trail learning). So these are app bindings over the focused editor, made
// while the editor has the keyboard, and the mode's keys only while the mode
// is on: every way out (Escape, Tab, a press, the bubble changing or going,
// the editor losing the keyboard, unmount) removes them, so they never take
// typing from the text.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { keymap } from "nsh"
import { shallowRef } from "nsh-vue"

/** Over the focused editor's own keys, and in it although it is a text input. */
const OVER_EDITOR = { overFocused: true, when: "always" } as const

export interface ToolbarKeysOptions {
  /** How many buttons the bubble shown has; 0 when no bubble takes the keyboard. */
  count(): number
  /**
   * Whether the keyboard stays on the bubble after button `index` is pressed
   * (a mark toggles and the bubble stays, as focus stays on main's button);
   * one that opens a menu or a field gives the keys up before it acts.
   */
  keeps(index: number): boolean
  /** Presses button `index`. */
  press(index: number): void
}

export type ToolbarKeys = ReturnType<typeof createToolbarKeys>

/** The bubble's keyboard mode of one editor. */
export function createToolbarKeys(options: ToolbarKeysOptions) {
  /** The button the keyboard is on, `null` while the keys are the text's. */
  const active = shallowRef<number | null>(null)
  let unbindEntry: (() => void) | undefined
  let unbindMode: (() => void) | undefined

  function leave() {
    unbindMode?.()
    unbindMode = undefined
    active.value = null
  }

  function move(to: (index: number, count: number) => number) {
    const count = options.count()
    if (active.value === null || count === 0) return leave()
    active.value = to(active.value, count)
  }

  function press() {
    const index = active.value
    if (index === null || index >= options.count()) return leave()
    if (!options.keeps(index)) leave()
    options.press(index)
  }

  /** Puts the keyboard on the bubble's first button, when a bubble shows. */
  function enter() {
    if (options.count() === 0) return
    unbindMode?.()
    active.value = 0
    unbindMode = keymap.bind(
      {
        left: () => move((i, n) => (i - 1 + n) % n),
        right: () => move((i, n) => (i + 1) % n),
        home: () => move(() => 0),
        end: () => move((_i, n) => n - 1),
        enter: press,
        space: press,
        escape: leave,
        tab: leave,
        "shift+tab": leave,
      },
      OVER_EDITOR,
    )
  }

  return {
    active,
    enter,
    leave,
    /** The editor has the keyboard: Alt+F10 moves it to the bubble. */
    focused() {
      unbindEntry?.()
      unbindEntry = keymap.bind("alt+f10", enter, OVER_EDITOR)
    },
    /** The editor lost the keyboard: no Alt+F10, and the mode ends. */
    blurred() {
      unbindEntry?.()
      unbindEntry = undefined
      leave()
    },
    dispose() {
      unbindEntry?.()
      unbindEntry = undefined
      leave()
    },
  }
}
