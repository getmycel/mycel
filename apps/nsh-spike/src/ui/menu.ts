// Menus as data: the rows `ActionMenu` and `ContextMenu` draw, and the native
// context menu (`popupMenu`), all from the same `MenuEntry` list, so a command
// reads the same in every menu.
import { keymap } from "nsh"
import { Menu as DesktopMenu, isAvailable as desktop, type MenuItem as DesktopMenuItem } from "nsh/desktop"
import { isHeading, isSeparator, type MenuEntry } from "./types"

/** A menu row as the templates draw it: one shape, no narrowing needed. */
export interface MenuRow {
  /** Unique in its menu (separators get one too). */
  key: string
  kind: "item" | "submenu" | "separator" | "heading"
  id: string
  label: string
  /** The shortcut as the platform writes it, or "". */
  keys: string
  disabled: boolean
  danger: boolean
  /** `null` for an entry that isn't checkable. */
  checked: boolean | null
  children: MenuRow[]
}

/** The rows of `entries`, submenus one level deep. */
export function menuRows(entries: readonly MenuEntry[], prefix = ""): MenuRow[] {
  return entries.map((entry, index): MenuRow => {
    if (isSeparator(entry)) {
      return { key: `${prefix}---${index}`, kind: "separator", id: "", label: "", keys: "", disabled: true, danger: false, checked: null, children: [] }
    }
    if (isHeading(entry)) {
      return { key: `${prefix}#${entry.heading}`, kind: "heading", id: "", label: entry.heading, keys: "", disabled: true, danger: false, checked: null, children: [] }
    }
    const children = entry.submenu && !prefix ? menuRows(entry.submenu, `${entry.id}/`) : []
    return {
      key: `${prefix}${entry.id}`,
      kind: entry.submenu ? "submenu" : "item",
      id: entry.id,
      label: entry.label,
      keys: entry.shortcut ? keymap.label(entry.shortcut) : "",
      disabled: entry.disabled ?? false,
      danger: entry.danger ?? false,
      checked: entry.checked ?? null,
      children,
    }
  })
}

/** `entries` as `nsh/desktop` menu items, each choosing `select(id)`. */
export function desktopMenuItems(entries: readonly MenuEntry[], select: (id: string) => void): DesktopMenuItem[] {
  return entries.map((entry): DesktopMenuItem => {
    if (isSeparator(entry)) return { type: "separator" }
    if (isHeading(entry)) return { label: entry.heading, disabled: true }
    if (entry.submenu) return { label: entry.label, disabled: entry.disabled, submenu: desktopMenuItems(entry.submenu, select) }
    return {
      label: entry.label,
      shortcut: entry.shortcut,
      disabled: entry.disabled,
      checked: entry.checked,
      destructive: entry.danger,
      onSelect: () => select(entry.id),
    }
  })
}

/**
 * Shows `entries` as the platform's own context menu at `at` (window points,
 * an `onContextMenu` event's position), else at the pointer; resolves once it
 * closed. Off the desktops there is none: use `ContextMenu.vue` there.
 */
export async function popupMenu(
  entries: readonly MenuEntry[],
  select: (id: string) => void,
  at?: { x: number; y: number },
): Promise<void> {
  if (!desktop) return
  await DesktopMenu.popup(desktopMenuItems(entries, select), at)
}
