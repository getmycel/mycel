// Which dialog is open: one at a time, by name, for the whole window. A
// command, a menu item or a button opens one (`showDialog("settings")`);
// `DialogHost.vue` draws whichever is open. Questions to the user
// (`prompt.ts`) are separate: they can come while a dialog is open.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { computed, shallowRef } from "nsh-vue"

export type DialogId =
  | "palette"
  | "shortcuts"
  | "settings"
  | "library"
  | "gallery"
  | "options"
  | "export"
  | "about"
  | "update"

const current = shallowRef<DialogId | null>(null)

/** The dialog open now, `null` when none (reactive). */
export const openDialog = computed(() => current.value)

/** Whether `id` is open (reactive). */
export const isDialogOpen = (id: DialogId): boolean => current.value === id

/** Opens `id`; one that was open gives way to it. */
export function showDialog(id: DialogId): void {
  current.value = id
}

/** Closes `id`, unless another dialog has taken its place meanwhile. */
export function hideDialog(id: DialogId): void {
  if (current.value === id) current.value = null
}

/** Opens `id` unless it is open, then closes it: a shortcut that comes and goes (the palette). */
export function toggleDialog(id: DialogId): void {
  if (current.value === id) current.value = null
  else current.value = id
}
