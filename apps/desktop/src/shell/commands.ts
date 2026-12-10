// The app's commands in one place: their ids, labels and shortcuts (the web
// app's `commands.ts` and the Tauri app's `menu.rs`, so a command has one id
// everywhere), what each one does in this window (registered by the feature
// that owns it), and the two ways in that the registry draws from that: the
// keyboard shortcuts (`keymap`) and the application menu (`nsh/desktop`).
//
//   useCommand("save", () => doc.save(), () => doc.dirty.value)
//
// A command nobody registered is left out of the menu and its key does
// nothing; one registered but not enabled is shown dimmed. `startCommands()`
// runs once, in the shell.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { cleanup, effect, keymap, platform } from "nsh"
import { Menu, isAvailable as desktop, type MenuItem as DesktopMenuItem } from "nsh/desktop"
import { computed, onUnmounted, shallowRef } from "nsh-vue"
import { desktopMenuItems } from "../ui/menu"
import type { MenuEntry } from "../ui/types"

export interface CommandSpec {
  /** What the command palette and tooltips call it (sentence case). */
  label: string
  /** What the application menu calls it (title case, as the Tauri app's `menu.rs`); `label` without one. */
  menuLabel?: string
  /** Its keyboard shortcut as `keymap` writes it (`"mod+alt+b"`). */
  keys?: string
}

export const COMMANDS = {
  "new-page": { label: "New page", menuLabel: "New Page", keys: "mod+n" },
  "new-folder": { label: "New folder", menuLabel: "New Folder" },
  "new-from-template": { label: "New from template…", menuLabel: "New from Template…" },
  open: { label: "Open…", keys: "mod+o" },
  "open-recent": { label: "Open recent", menuLabel: "Open Recent" },
  import: { label: "Import…" },
  // `menu.rs`'s File and Edit items the UI runs itself (no accelerator for undo and redo: the editor takes those keys).
  "close-window": { label: "Close window", menuLabel: "Close Window", keys: "mod+w" },
  quit: { label: "Quit", menuLabel: "Quit", keys: "mod+q" },
  undo: { label: "Undo", menuLabel: "Undo" },
  redo: { label: "Redo", menuLabel: "Redo" },
  "view-edit": { label: "Editor only", menuLabel: "Editor Only" },
  "view-split": { label: "Editor and preview", menuLabel: "Editor and Preview" },
  "view-preview": { label: "Preview only", menuLabel: "Preview Only" },
  "toggle-source": { label: "Edit as Typst source or as blocks", menuLabel: "Edit as Typst Source", keys: "mod+alt+s" },
  "show-caret": { label: "Show the caret in the preview", menuLabel: "Show Caret in Preview", keys: "mod+alt+p" },
  "toggle-sidebar": { label: "Show or hide the sidebar", menuLabel: "Toggle Sidebar", keys: "mod+alt+b" },
  "toggle-split": { label: "Two pages side by side", menuLabel: "Two Pages Side by Side", keys: "mod+\\" },
  "open-to-side": { label: "Open this page to the side", menuLabel: "Open to the Side" },
  "command-palette": { label: "Find a command or page…", menuLabel: "Find a Command or Page…", keys: "mod+p" },
  "template-options": { label: "Template options…", menuLabel: "Template Options…" },
  files: { label: "Files…" },
  "export-pdf": { label: "Export PDF" },
  "export-html": { label: "Export HTML" },
  export: { label: "Export…" },
  "export-mycel": { label: "Export .mycel" },
  "close-file": { label: "Close file", menuLabel: "Close File" },
  "show-in-folder": { label: "Show in folder", menuLabel: "Show in Folder" },
  "copy-into-workspace": { label: "Copy into workspace", menuLabel: "Copy into Workspace" },
  "export-typst": { label: "Export .typ" },
  "export-to-folder": { label: "Export to folder…", menuLabel: "Export to Folder…" },
  save: { label: "Save to file", menuLabel: "Save", keys: "mod+s" },
  "save-as": { label: "Save as…", menuLabel: "Save As…", keys: "mod+shift+s" },
  star: { label: "Star", menuLabel: "Star or Unstar" },
  delete: { label: "Delete page…", menuLabel: "Delete Page…" },
  library: { label: "Library…" },
  fonts: { label: "Fonts…" },
  plugins: { label: "Plugins…" },
  shortcuts: { label: "Keyboard shortcuts", menuLabel: "Keyboard Shortcuts", keys: "mod+/" },
  settings: { label: "Settings…", keys: "mod+," },
  about: { label: "About Mycel" },
  "check-updates": { label: "Check for updates…", menuLabel: "Check for Updates…" },
  "show-menu-bar": { label: "Show menu bar", menuLabel: "Show Menu Bar", keys: "mod+m" },
  // The menu's side of the same toggle (`menu.rs`): the palette shows the menu bar again.
  "hide-menu-bar": { label: "Hide menu bar", menuLabel: "Hide Menu Bar", keys: "mod+m" },
} as const satisfies Record<string, CommandSpec>

export type CommandId = keyof typeof COMMANDS

/** The command palette's commands, in the web app's order (`PALETTE` there). */
export const PALETTE: readonly CommandId[] = [
  "view-edit",
  "view-split",
  "view-preview",
  "toggle-source",
  "show-caret",
  "toggle-sidebar",
  "toggle-split",
  "open-to-side",
  "new-page",
  "new-folder",
  "new-from-template",
  "template-options",
  "files",
  "export-pdf",
  "export-html",
  "export-typst",
  "export-mycel",
  "export",
  "export-to-folder",
  "save",
  "save-as",
  "star",
  "show-in-folder",
  "copy-into-workspace",
  "close-file",
  "library",
  "fonts",
  "plugins",
  "settings",
  "shortcuts",
  "show-menu-bar",
  "check-updates",
  "about",
  "delete",
]

/** What a feature registered for a command. */
interface Registration {
  run: () => unknown
  /** Whether it can act now (read in effects: a signal-backed getter stays current). */
  enabled?: () => boolean
  /** For a toggle or a choice (the view modes): whether it is on. */
  checked?: () => boolean
}

/** A submenu whose items a feature gives (Open Recent's files). */
interface SubmenuRegistration {
  items: () => readonly MenuEntry[]
  select: (id: string) => void
}

const registered = shallowRef<ReadonlyMap<CommandId, Registration>>(new Map())
const submenus = shallowRef<ReadonlyMap<CommandId, SubmenuRegistration>>(new Map())

function withEntry<K, V>(map: ReadonlyMap<K, V>, key: K, value: V | undefined): ReadonlyMap<K, V> {
  const next = new Map(map)
  if (value === undefined) next.delete(key)
  else next.set(key, value)
  return next
}

/**
 * Makes `id` run `handler` from its shortcut, the application menu and the
 * palette; `enabled` says whether it can act now, `checked` whether a toggle
 * is on. A later registration of the same id replaces it. Returns the function
 * that removes it (only while it is still the registration in place).
 */
export function register(
  id: CommandId,
  handler: () => unknown,
  enabled?: () => boolean,
  checked?: () => boolean,
): () => void {
  const entry: Registration = { run: handler, enabled, checked }
  registered.value = withEntry(registered.value, id, entry)
  return () => {
    if (registered.value.get(id) === entry) registered.value = withEntry(registered.value, id, undefined)
  }
}

/** `register` for as long as the calling component lives: call it in a component's setup. */
export function useCommand(id: CommandId, handler: () => unknown, enabled?: () => boolean, checked?: () => boolean): void {
  onUnmounted(register(id, handler, enabled, checked))
}

/**
 * Gives command `id` a submenu in the application menu (Open Recent), its
 * entries read again whenever what `items` reads changes; choosing one calls
 * `select` with its id. Returns the function that removes it.
 */
export function registerSubmenu(id: CommandId, items: () => readonly MenuEntry[], select: (entryId: string) => void): () => void {
  const entry: SubmenuRegistration = { items, select }
  submenus.value = withEntry(submenus.value, id, entry)
  return () => {
    if (submenus.value.get(id) === entry) submenus.value = withEntry(submenus.value, id, undefined)
  }
}

/** `registerSubmenu` for as long as the calling component lives. */
export function useSubmenu(id: CommandId, items: () => readonly MenuEntry[], select: (entryId: string) => void): void {
  onUnmounted(registerSubmenu(id, items, select))
}

/** Whether `id` is registered (reactive). */
export const isRegistered = (id: CommandId): boolean => registered.value.has(id)

/** Whether `id` is registered and can act now (reactive). */
export function isEnabled(id: CommandId): boolean {
  const entry = registered.value.get(id)
  return entry !== undefined && (entry.enabled?.() ?? true)
}

/** Whether toggle `id` is on (reactive); `undefined` for a command that isn't a toggle. */
export function isChecked(id: CommandId): boolean | undefined {
  return registered.value.get(id)?.checked?.()
}

/**
 * Runs `id` when it is registered and enabled: `true` when it ran. A handler's
 * failure is logged, never thrown at the menu or key that ran it: a feature
 * reports its own failures to the user.
 */
export function run(id: CommandId): boolean {
  if (!isEnabled(id)) return false
  const entry = registered.value.get(id)
  try {
    const result = entry?.run()
    if (result instanceof Promise) result.catch((error: unknown) => console.error(`command ${id} failed:`, error))
  } catch (error) {
    console.error(`command ${id} failed:`, error)
  }
  return true
}

/** The command's shortcut as the platform writes it (`⌘⌥B`, `Ctrl+Alt+B`), or "". */
export function shortcutLabel(id: CommandId): string {
  const keys: string | undefined = (COMMANDS[id] as CommandSpec).keys
  return keys ? keymap.label(keys) : ""
}

/** The command's keystroke (`"mod+alt+b"`), for a tooltip or a `ui` control's `shortcut`. */
export const shortcutOf = (id: CommandId): string | undefined => (COMMANDS[id] as CommandSpec).keys

/** The palette's commands that are registered, with their state (reactive). */
export const paletteCommands = computed(() =>
  PALETTE.filter((id) => registered.value.has(id)).map((id) => ({
    id,
    label: COMMANDS[id].label,
    keys: shortcutLabel(id),
    enabled: isEnabled(id),
  })),
)

const separator = { type: "separator" } as const

/**
 * The menu's item for `id`. Every command of `menu.rs` has its place from the
 * start: one nobody registered yet shows dimmed, and gets its shortcut once a
 * feature registers it (so a key shared by two commands, Ctrl+M, has one owner).
 */
function menuItem(id: CommandId): DesktopMenuItem {
  const spec: CommandSpec = COMMANDS[id]
  const label = spec.menuLabel ?? spec.label
  const submenu = submenus.value.get(id)
  if (submenu) {
    return { label, submenu: desktopMenuItems(submenu.items(), submenu.select) }
  }
  const known = registered.value.has(id)
  return {
    label,
    shortcut: known ? spec.keys : undefined,
    disabled: !isEnabled(id),
    checked: isChecked(id),
    onSelect: () => void run(id),
  }
}

/** Groups of items with one separator between non-empty groups. */
function grouped(groups: readonly (readonly (DesktopMenuItem | null)[])[]): DesktopMenuItem[] {
  const out: DesktopMenuItem[] = []
  for (const group of groups) {
    const items = group.filter((item): item is DesktopMenuItem => item !== null)
    if (!items.length) continue
    if (out.length) out.push(separator)
    out.push(...items)
  }
  return out
}

const ids = (...list: CommandId[]): DesktopMenuItem[] => list.map(menuItem)

/**
 * The application menu, laid out as the Tauri app's (`menu.rs`): File, Edit,
 * View, Page, Help, and on macOS the app menu first. Read in an effect, so it
 * follows registrations, enabled states, checks and submenus.
 */
export function applicationMenu(): DesktopMenuItem[] {
  const mac = platform.os === "macos"
  const top = (label: string, items: DesktopMenuItem[]): DesktopMenuItem | null =>
    items.length ? { label, submenu: items } : null
  // File, Edit, View, Page and Help hold `menu.rs`'s items in its order and groups; macOS's
  // app menu comes first and takes Settings (`menu.rs` has none, and keeps it in Edit).
  const menus: (DesktopMenuItem | null)[] = [
    mac
      ? top(
          "Mycel",
          grouped([
            ids("about"),
            ids("settings"),
            [{ role: "hide" }, { role: "hideOthers" }, { role: "showAll" }],
            [{ role: "quit" }],
          ]),
        )
      : null,
    top(
      "File",
      grouped([
        ids("new-page", "new-folder", "new-from-template"),
        ids("open", "open-recent", "import"),
        ids("library"),
        ids("save", "save-as", "export"),
        // The system's own on macOS (⌘W, ⌘Q); elsewhere the UI's, through the unsaved-changes guard.
        // Quit is the role, too: NSH adds its own Quit to a File menu that has none. The role asks
        // through the quit request, which the unsaved-changes guard answers (`windowCommands.ts`).
        mac ? [{ role: "close" }] : [...ids("close-window"), { role: "quit" }],
      ]),
    ),
    top(
      "Edit",
      grouped([
        ids("undo", "redo"),
        // Always the roles: a menu without them gets NSH's own Edit menu added beside this one.
        [{ role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }],
        mac ? [] : ids("settings"),
      ]),
    ),
    top(
      "View",
      grouped([
        ids("view-edit", "view-split", "view-preview"),
        ids("toggle-sidebar", "show-caret"),
        ids("toggle-split"),
        // Only reachable while the bar shows, so it can always say "Hide"; macOS's bar is the system's.
        mac ? [] : ids("hide-menu-bar"),
      ]),
    ),
    top("Page", grouped([ids("template-options", "files", "open-to-side", "star"), ids("delete")])),
    top("Help", grouped([ids("shortcuts"), ids("check-updates"), ids("about")])),
  ]
  return menus.filter((menu): menu is DesktopMenuItem => menu !== null)
}

/** Whether `keymap.bind` refused a keystroke because the platform keeps it (quit, hide, minimize, full screen). */
export const isReserved = (error: unknown): boolean => String(error).includes("cannot be bound")

/**
 * Binds every registered command's shortcut and sets the application menu,
 * both following the registry, for as long as the calling component lives.
 * Call once, in the shell.
 */
export function startCommands(): void {
  // One binding per registered command with a key: it runs the command, or
  // does nothing while it is disabled. The binding comes before the menu's
  // item of the same shortcut, so each key has one owner. `overFocused`: the
  // app's shortcuts win over a focused editor, which otherwise takes them all
  // (main's window listener runs whatever the editor did with the key).
  effect(() => {
    const removers: (() => void)[] = []
    for (const id of registered.value.keys()) {
      const keys: string | undefined = (COMMANDS[id] as CommandSpec).keys
      if (!keys) continue
      try {
        removers.push(keymap.bind(keys, () => void run(id), { overFocused: true }))
      } catch (error) {
        // A keystroke the platform keeps for itself (Ctrl+Q, ⌘M on macOS) is left unbound
        // without a word: the menu still has the command. NSH names those ("cannot be
        // bound: it quits the app"), so its own list of them is the one followed.
        if (!isReserved(error)) console.warn(`no shortcut ${keys} for ${id}:`, error)
      }
    }
    cleanup(() => {
      for (const remove of removers) remove()
    })
  })
  if (desktop) {
    effect(() => Menu.setApplicationMenu(applicationMenu()))
    cleanup(() => Menu.setApplicationMenu(null))
  }
}

/**
 * The header's ⋯ menu for a workspace page (main's `PAGE_MENU`): page settings, export,
 * destructive last. Saving lives in the File menu, starring next to the title.
 */
export const PAGE_MENU: readonly (readonly CommandId[])[] = [["template-options", "files"], ["export", "export-to-folder"], ["delete"]]

/**
 * The ⋯ menu of an open file's page (main's `FILE_MENU`, desktop): no Delete, since closing
 * it never touches the file.
 */
export const FILE_MENU: readonly (readonly CommandId[])[] = [
  ["template-options", "files"],
  ["save", "export"],
  ["show-in-folder", "copy-into-workspace"],
  ["close-file"],
]

/**
 * The header's "Page actions" menu: `FILE_MENU` while an open file's page shows (Close file
 * can act), `PAGE_MENU` otherwise, made of the commands that are registered, in groups with
 * a line between them; one that can't act now is dimmed. Empty when no document has
 * registered any. Reactive.
 */
export function pageMenuEntries(): MenuEntry[] {
  const groups = isEnabled("close-file") ? FILE_MENU : PAGE_MENU
  const out: MenuEntry[] = []
  for (const group of groups) {
    const rows = group
      .filter((id) => registered.value.has(id))
      .map((id): MenuEntry => ({
        id,
        label: COMMANDS[id].label,
        shortcut: (COMMANDS[id] as CommandSpec).keys,
        disabled: !isEnabled(id),
        danger: id === "delete",
      }))
    if (!rows.length) continue
    if (out.length) out.push({ separator: true })
    out.push(...rows)
  }
  return out
}
