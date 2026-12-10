// The command registry and the theme mapping, as plain functions: what the
// menu holds for what is registered, every shortcut's validity, and the
// theme tokens the app was built with. `shell.test.tsx` checks the same in
// the running app.
import { expect, test } from "nsh/test"
import { keymap, platform } from "nsh"
import type { MenuItem } from "nsh/desktop"
import builtTheme from "../../theme.json"
import {
  applicationMenu,
  COMMANDS,
  isChecked,
  isEnabled,
  isReserved,
  isRegistered,
  pageMenuEntries,
  PALETTE,
  paletteCommands,
  register,
  registerSubmenu,
  run,
  shortcutLabel,
  type CommandId,
} from "./commands"
import { DEFAULT_CHOICE, parseChoice } from "./theme"
import { nshTheme, THEME_COLORS, THEMES, themeById, type Theme } from "./themes"
import { DEFAULT_LAYOUT, parseLayout, SIDEBAR_MAX } from "./layout"

type Labelled = Extract<MenuItem, { label?: string }>

/** The top-level menu labelled `label`'s items. */
function menu(label: string): Labelled[] {
  const top = applicationMenu().find((item): item is Labelled => "label" in item && item.label === label)
  return ((top?.submenu ?? []) as MenuItem[]).filter((item): item is Labelled => !("type" in item))
}
const labels = (items: Labelled[]) => items.map((item) => item.label ?? `(${item.role})`)

test("every command's shortcut is a keystroke the keymap takes", () => {
  for (const id of Object.keys(COMMANDS) as CommandId[]) {
    const keys: string | undefined = (COMMANDS[id] as { keys?: string }).keys
    if (!keys) continue
    expect(() => keymap.label(keys)).not.toThrow()
    expect(shortcutLabel(id).length > 0).toBe(true)
  }
})

test("the palette lists main's commands once each, all known", () => {
  expect(PALETTE.length).toBe(34)
  expect(new Set(PALETTE).size).toBe(PALETTE.length)
  for (const id of PALETTE) expect(COMMANDS[id].label.length > 0).toBe(true)
  expect(PALETTE.slice(0, 3)).toEqual(["view-edit", "view-split", "view-preview"])
  expect(PALETTE[PALETTE.length - 1]).toBe("delete")
})

test("a registered command runs, reports its state, and leaves when removed", () => {
  let runs = 0
  let on = false
  let can = true
  const remove = register("show-caret", () => runs++, () => can, () => on)
  expect(isRegistered("show-caret")).toBe(true)
  expect(run("show-caret")).toBe(true)
  expect(runs).toBe(1)
  can = false
  expect(isEnabled("show-caret")).toBe(false)
  expect(run("show-caret")).toBe(false)
  expect(runs).toBe(1)
  on = true
  expect(isChecked("show-caret")).toBe(true)
  remove()
  expect(isRegistered("show-caret")).toBe(false)
  expect(run("show-caret")).toBe(false)
})

test("a handler's failure is logged, not thrown at the menu or key that ran it", () => {
  const remove = register("about", () => {
    throw new Error("boom")
  })
  expect(() => run("about")).not.toThrow()
  remove()
})

test("a later registration replaces the first, and the first's removal leaves it", () => {
  const calls: string[] = []
  const first = register("star", () => calls.push("first"))
  const second = register("star", () => calls.push("second"))
  first()
  expect(isRegistered("star")).toBe(true)
  run("star")
  expect(calls).toEqual(["second"])
  second()
  expect(isRegistered("star")).toBe(false)
})

test("the menu shows every command of menu.rs from the start, dimmed until a feature registers it", () => {
  const save = menu("File").find((item) => item.label === "Save")
  expect(save?.disabled).toBe(true)
  expect(save?.shortcut).toBe(undefined)
  const removeSave = register("save", () => undefined, () => false)
  const removeOpen = register("open", () => undefined)
  const file = menu("File")
  expect(file.find((item) => item.label === "Save")?.disabled).toBe(true)
  expect(file.find((item) => item.label === "Save")?.shortcut).toBe("mod+s")
  expect(file.find((item) => item.label === "Open…")?.disabled).toBe(false)
  removeSave()
  removeOpen()
  expect(menu("File").find((item) => item.label === "Save")?.disabled).toBe(true)
})

/** A menu's entries as `label` or `-` for a separator, to compare a whole menu's layout at once. */
function layout(label: string): string[] {
  const top = applicationMenu().find((item): item is Labelled => "label" in item && item.label === label)
  return ((top?.submenu ?? []) as MenuItem[]).map((item) => ("type" in item ? "-" : (item.label ?? `(${item.role})`)))
}

test("the menus are main's: menu.rs's items in its order and groups", () => {
  if (platform.os === "macos") return
  expect(applicationMenu().map((item) => ("label" in item ? item.label : ""))).toEqual(["File", "Edit", "View", "Page", "Help"])
  expect(layout("File")).toEqual([
    "New Page", "New Folder", "New from Template…", "-",
    "Open…", "Open Recent", "Import…", "-",
    "Library…", "-",
    "Save", "Save As…", "Export…", "-",
    "Close Window", "(quit)",
  ])
  expect(layout("Edit")).toEqual(["Undo", "Redo", "-", "(cut)", "(copy)", "(paste)", "(selectAll)", "-", "Settings…"])
  expect(layout("View")).toEqual([
    "Editor Only", "Editor and Preview", "Preview Only", "-",
    "Toggle Sidebar", "Show Caret in Preview", "-",
    "Two Pages Side by Side", "-",
    "Hide Menu Bar",
  ])
  expect(layout("Page")).toEqual(["Template Options…", "Files…", "Open to the Side", "Star or Unstar", "-", "Delete Page…"])
  expect(layout("Help")).toEqual(["Keyboard Shortcuts", "-", "Check for Updates…", "-", "About Mycel"])
})

test("the view modes are checkable items of the View menu, in menu.rs's order", () => {
  let mode = "split"
  const removers = (["edit", "split", "preview"] as const).map((m) =>
    register(`view-${m}`, () => (mode = m), undefined, () => mode === m),
  )
  const view = menu("View")
  expect(labels(view).slice(0, 3)).toEqual(["Editor Only", "Editor and Preview", "Preview Only"])
  expect(view.map((item) => item.checked).slice(0, 3)).toEqual([false, true, false])
  view[2]?.onSelect?.()
  expect(mode).toBe("preview")
  for (const remove of removers) remove()
})

test("a submenu follows what its feature gives and reports the choice", () => {
  const chosen: string[] = []
  const remove = registerSubmenu(
    "open-recent",
    () => [{ id: "/a.typ", label: "a.typ" }, { separator: true }, { id: "clear-recent", label: "Clear Recent" }],
    (id) => chosen.push(id),
  )
  const recent = menu("File").find((item) => item.label === "Open Recent")
  const items = (recent?.submenu ?? []) as Labelled[]
  expect(items.length).toBe(3)
  items[0]?.onSelect?.()
  items[2]?.onSelect?.()
  expect(chosen).toEqual(["/a.typ", "clear-recent"])
  remove()
  const gone = menu("File").find((item) => item.label === "Open Recent")
  expect(gone?.submenu).toBe(undefined)
  expect(gone?.disabled).toBe(true)
})

test("the palette lists what is registered, in its order, with shortcuts", () => {
  const removers = [register("save", () => undefined), register("toggle-sidebar", () => undefined, () => false)]
  expect(paletteCommands.value.map((c) => c.id)).toEqual(["toggle-sidebar", "save"])
  expect(paletteCommands.value[0]?.enabled).toBe(false)
  expect(paletteCommands.value[1]?.keys).toBe(keymap.label("mod+s"))
  for (const remove of removers) remove()
})

test("theme.json is Mycel's light and dark themes as NSH tokens", () => {
  const built = nshTheme(themeById("mycel-light") as Theme, themeById("mycel-dark") as Theme)
  expect(builtTheme).toEqual({ name: "mycel", ...built })
})

test("every theme gives every token role a value in both schemes", () => {
  expect(THEMES.length).toBe(6)
  for (const theme of THEMES) {
    const tokens = nshTheme(theme, theme).cssVars
    for (const scheme of ["light", "dark"] as const) {
      for (const color of THEME_COLORS) expect(typeof theme.colors[color]).toBe("string")
      expect(tokens[scheme].background).toBe(theme.colors.bg)
      expect(tokens[scheme].primary).toBe(theme.colors.accent)
      expect(Object.keys(tokens[scheme]).length).toBe(Object.keys(built().light).length)
    }
  }
})

const built = () => nshTheme(themeById("mycel-light") as Theme, themeById("mycel-dark") as Theme).cssVars

test("a stored theme choice is read back, and anything unknown is the default", () => {
  expect(parseChoice(null)).toEqual(DEFAULT_CHOICE)
  expect(parseChoice("not json")).toEqual(DEFAULT_CHOICE)
  expect(parseChoice(JSON.stringify({ mode: "catppuccin-mocha" })).mode).toBe("catppuccin-mocha")
  expect(parseChoice(JSON.stringify({ mode: "gone" })).mode).toBe("system")
  // A dark theme can't be the light pick.
  expect(parseChoice(JSON.stringify({ light: "catppuccin-mocha" })).light).toBe(DEFAULT_CHOICE.light)
  expect(parseChoice(JSON.stringify({ previewDim: 90 })).previewDim).toBe(50)
})

test("a stored layout is read back within its limits", () => {
  expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT)
  const read = parseLayout(JSON.stringify({ sidebarOpen: false, sidebarWidth: 9000, split: true, focused: "b", panes: { b: { mode: "preview" } } }))
  expect(read.sidebarOpen).toBe(false)
  expect(read.sidebarWidth).toBe(SIDEBAR_MAX)
  expect(read.focused).toBe("b")
  expect(read.panes.b.mode).toBe("preview")
  expect(read.panes.a.mode).toBe("split")
  // The second pane can't have the focus while there is one.
  expect(parseLayout(JSON.stringify({ split: false, focused: "b" })).focused).toBe("a")
})

test("a shortcut the platform keeps is left unbound without a warning, anything else still warns", () => {
  let reserved: unknown
  try {
    keymap.bind(platform.os === "macos" || platform.os === "ios" ? "mod+q" : "ctrl+q", () => undefined)
  } catch (error) {
    reserved = error
  }
  expect(reserved).toBeDefined()
  expect(isReserved(reserved)).toBe(true)
  expect(isReserved(new TypeError('keymap.bind: unknown key "banana"'))).toBe(false)
})

test("each top-level menu is there once", () => {
  const labels = applicationMenu().map((item) => ("label" in item ? item.label : undefined))
  expect(labels.filter((label) => label !== undefined).length).toBe(labels.length)
  expect(new Set(labels).size).toBe(labels.length)
  expect(labels).toEqual(["File", "Edit", "View", "Page", "Help"])
})

test("the Page actions menu is main's page menu for a workspace page and its file menu for an open file's page", () => {
  let file = false
  const ids: CommandId[] = ["template-options", "files", "export", "export-to-folder", "delete", "save", "show-in-folder", "copy-into-workspace"]
  const removers = ids.map((id) => register(id, () => undefined, id === "delete" || id === "export-to-folder" ? () => !file : undefined))
  removers.push(register("close-file", () => undefined, () => file))
  const rows = () => pageMenuEntries().map((e) => ("separator" in e && e.separator ? "-" : ("label" in e ? e.label : "?")))
  try {
    expect(rows()).toEqual(["Template options…", "Files…", "-", "Export…", "Export to folder…", "-", "Delete page…"])
    file = true
    expect(rows()).toEqual(["Template options…", "Files…", "-", "Save to file", "Export…", "-", "Show in folder", "Copy into workspace", "-", "Close file"])
  } finally {
    for (const remove of removers) remove()
  }
  expect(pageMenuEntries()).toEqual([])
})
