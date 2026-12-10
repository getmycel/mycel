// Messages worth hearing that nothing on screen says as it happens (main's
// `useAnnouncer.ts`): going offline and back, and a new page or folder made
// in the sidebar (its row appears, opened; main says nothing). The rest already
// reach screen readers: a toast (`notify`) is an alert, read as it shows.
// Routine progress ("Compiled in 6 ms") is never announced.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { announce } from "nsh"
import { shallowRef } from "nsh-vue"

const last = shallowRef("")

/** Has the screen reader read `text` (VoiceOver, TalkBack; NSH's `announce`). */
export function announceText(text: string): void {
  last.value = text
  try {
    announce(text)
  } catch (error) {
    // Where the platform has no screen reader to tell, the message is only lost.
    console.warn(`couldn't announce "${text}": ${String(error)}`)
  }
}

/** The last message announced (reactive), for the headless tests: the screen reader isn't there. */
export const lastAnnounced = (): string => last.value
