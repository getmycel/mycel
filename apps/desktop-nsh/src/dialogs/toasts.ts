// Toasts: short messages at the top of the window ("Exported PDF", "Menu bar
// hidden…"), main's `useToasts.ts`. A press dismisses one; errors stay twice as
// long. `ToastStack.vue` draws them; any feature calls `notify`.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { ToastManager, type ToastEntry } from "nsh/base"
import { shallowRef } from "nsh-vue"

/** How long a message stays, in milliseconds; an error stays twice as long. */
export const TOAST_MS = 5000

/** What a toast holds. */
export interface ToastValue {
  text: string
  error: boolean
}

const manager = new ToastManager()
const shown = shallowRef<readonly ToastEntry[]>([])
let timer: ReturnType<typeof setInterval> | null = null
let next = 0

/** The toasts on screen, oldest first (reactive). */
export const visibleToasts = (): readonly ToastEntry[] => shown.value

/** The text and kind of `entry`. */
export const toastValue = (entry: ToastEntry): ToastValue => entry.value as ToastValue

function sync() {
  shown.value = manager.visible(3)
  if (shown.value.length === 0 && timer !== null) {
    clearInterval(timer)
    timer = null
  }
}

/** Advances the toasts' lifecycle; `paused` while the pointer is on the stack, so it can be read. */
let paused = false
export const pauseToasts = (value: boolean): void => {
  paused = value
}

function ensureTimer() {
  if (timer !== null) return
  timer = setInterval(() => {
    if (manager.advance(paused).changed) sync()
  }, 50)
}

/** Shows `text`; `error` for a failure, which stays longer. Returns the toast's id. */
export function notify(text: string, error = false): string {
  const id = `toast-${next++}`
  manager.push(id, { text, error } satisfies ToastValue, { timeout: error ? TOAST_MS * 2 : TOAST_MS })
  sync()
  ensureTimer()
  return id
}

/** Sets toast `id` aside now. */
export function dismissToast(id: string): void {
  manager.dismiss(id)
  sync()
}

/** Dismisses the newest toast (Escape over the stack). */
export function dismissNewest(): void {
  const newest = [...shown.value].reverse().find((t) => t.status !== "ending")
  if (newest) dismissToast(newest.id)
}
