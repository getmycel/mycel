// Mycel's motion tokens (DESIGN.md, "Motion tokens"): every duration, easing,
// distance and scale the `ui` layer and the shell move with. Components take
// these class strings and values; nothing else writes a duration.
//
// Reduced motion: each class string ends in its `motion-reduce:` reset, and
// code that animates layout asks `moves()` first.
import { LayoutAnimation, reduceMotion, type MotionSpec } from "nsh"

/** Durations, in milliseconds. */
export const DURATION = {
  /** A hover wash, a color change. */
  instant: 120,
  /** A press, a control's state. */
  fast: 180,
  /** Moving into place: a selection sliding, a panel showing, a menu leaving. */
  base: 240,
  /** Reveals: a menu or dialog opening. */
  slow: 360,
} as const

/** Whether motion plays (the user didn't ask for less). */
export const moves = (): boolean => !reduceMotion()

/**
 * Animates the layout change of the next commit (a sidebar collapsing, a pane
 * opening): call it just before the state change that causes it, and only for
 * a change the user made. Nothing with reduced motion.
 */
export function glideNextLayout(): void {
  if (!moves()) return
  LayoutAnimation.configureNext(LayoutAnimation.create(DURATION.base, "easeInEaseOut", "opacity"))
}

/** A highlight fading out (a block the preview revealed): its colour at `slow`, ease-out. */
export const REVEAL_FADE = "transition-colors duration-360 ease-out motion-reduce:transition-none"
/** A hover wash coming in: color transitions at `instant`. */
export const WASH = "transition-colors duration-120 ease-out motion-reduce:transition-none"

/**
 * A press on a button: the whole control settles to 0.97 at `fast` on the soft
 * settle curve, with its wash (`instant`).
 */
export const PRESS =
  "transition duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] disabled:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100"

/** A press on an icon button: 0.95. */
export const PRESS_ICON =
  "transition duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.95] disabled:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100"

/** One selection sliding to the chosen item (`base`, ease-in-out). */
export const SLIDE = "transition-transform duration-240 ease-in-out motion-reduce:transition-none"

/**
 * A popup (menu, popover) growing out of its trigger: from 0.97 and
 * transparent, slid 4pt toward it, at `slow`, ease-out; leaving faster
 * (`base`, ease-in) and without the slide.
 */
export const POPUP_MOTION = {
  base: "transition duration-360 ease-out origin-top-left motion-reduce:transition-none",
  starting: "opacity-0 scale-[0.97] -translate-y-1",
  ending: "opacity-0 scale-[0.97] duration-240 ease-in",
} as const

/** A tooltip fading in at `instant` and out at `instant`. */
export const TOOLTIP_MOTION = {
  base: "transition-opacity duration-120 ease-out motion-reduce:transition-none",
  starting: "opacity-0",
  ending: "opacity-0",
} as const

/**
 * `POPUP_MOTION`'s entrance as a motion, for a popup that `<Transition>` brings
 * in (the editor's bubbles): from 0.97 and transparent, 4pt above, at `slow`,
 * ease-out. Reduced motion lands it at once.
 */
export const POPUP_ENTER: MotionSpec = {
  keyframes: { opacity: [0, 1], scale: [0.97, 1], translateY: [-4, 0] },
  duration: DURATION.slow,
  easing: "easeOut",
}
