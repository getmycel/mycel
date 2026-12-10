// The dialogs lane's plain functions: which dialog is open, what the palette
// lists, the shortcuts dialog's groups, the unsaved-changes sentence and
// guard, the export file names, and the settings lists.
import { expect, test } from "nsh/test"
import { COMMANDS } from "../shell/commands"
import { THEMES } from "../shell/themes"
import { hideDialog, isDialogOpen, openDialog, showDialog, toggleDialog } from "./dialogs"
import { fileStem, FORMATS, isExportFormat } from "./exports"
import { MAX_PAGES, paletteItems, palettePagesOf, parseTarget } from "./palette"
import { dimReading, families, schemeOptions, systemOption, themeOptions } from "./settings"
import { shortcutGroups } from "./shortcuts"
import { addUnsavedSource, unsavedMessage, unsavedNames } from "./unsaved"

test("one dialog is open at a time and a late close leaves the new one", () => {
  showDialog("settings")
  expect(isDialogOpen("settings")).toBe(true)
  showDialog("about")
  expect(isDialogOpen("settings")).toBe(false)
  hideDialog("settings")
  expect(openDialog.value).toBe("about")
  toggleDialog("about")
  expect(openDialog.value).toBe(null)
  toggleDialog("palette")
  expect(isDialogOpen("palette")).toBe(true)
  hideDialog("palette")
})

test("the palette lists the enabled commands that match every word, then the pages once something is typed", () => {
  const commands = [
    { id: "settings", label: "Settings…", enabled: true },
    { id: "export-pdf", label: "Export PDF", enabled: false },
    { id: "about", label: "About Mycel", enabled: true },
  ] as const
  const pages = [
    { id: "1", title: "Settings notes", location: "Thesis" },
    { id: "2", title: "", location: undefined },
  ]
  expect(paletteItems("", commands, pages).map((r) => r.id)).toEqual(["c:settings", "c:about"])
  const typed = paletteItems("set", commands, pages)
  expect(typed.map((r) => r.id)).toEqual(["c:settings", "p:1"])
  expect(typed[1]).toMatchObject({ label: "Settings notes", detail: "Thesis", group: "Pages" })
  expect(paletteItems("thesis set", commands, pages).map((r) => r.id)).toEqual(["p:1"])
  expect(paletteItems("untitled", commands, pages).map((r) => r.id)).toEqual(["p:2"])
  expect(paletteItems("zzz", commands, pages)).toEqual([])
})

test("the palette lists at most MAX_PAGES pages and tells a command's row from a page's", () => {
  const many = Array.from({ length: MAX_PAGES + 5 }, (_, i) => ({ id: String(i), title: `Note ${i}` }))
  expect(paletteItems("note", [], many)).toHaveLength(MAX_PAGES)
  expect(parseTarget("c:settings")).toEqual({ kind: "command", id: "settings" })
  expect(parseTarget("p:abc")).toEqual({ kind: "page", id: "abc" })
  expect(parseTarget("x")).toBe(null)
})

test("a palette command row carries its shortcut when it has one", () => {
  const rows = paletteItems("", [{ id: "settings", label: COMMANDS.settings.label, enabled: true }], [])
  expect(rows[0]?.shortcut).toBe("mod+,")
})

test("the palette's pages are the workspace's pages with their folders, not folders or file pages", () => {
  const index = [
    { id: "f", kind: "folder", title: "Thesis" },
    { id: "g", kind: "folder", title: "Drafts", parentId: "f" },
    { id: "p", kind: "page", title: "Intro", parentId: "g" },
    { id: "q", kind: "page", title: "", parentId: null },
    { id: "x", kind: "page", title: "On disk", file: "/a/b.typ" },
  ]
  expect(palettePagesOf(index)).toEqual([
    { id: "p", title: "Intro", location: "Thesis / Drafts" },
    { id: "q", title: "Untitled", location: undefined },
  ])
  // A folder that is its own ancestor can't loop.
  const loop = [
    { id: "a", kind: "folder", title: "A", parentId: "b" },
    { id: "b", kind: "folder", title: "B", parentId: "a" },
    { id: "p", kind: "page", title: "P", parentId: "a" },
  ]
  expect(palettePagesOf(loop)).toHaveLength(1)
})

test("the shortcut groups are main's, with the file and menu-bar groups on the desktop and off macOS", () => {
  const titles = (mac: boolean, desktop: boolean) => shortcutGroups(mac, desktop).map((g) => g.title)
  expect(titles(false, false)).toEqual(["Formatting", "Blocks", "Editing", "Typing like Typst", "App"])
  expect(titles(false, true)).toEqual(["Formatting", "Blocks", "Editing", "Typing like Typst", "App", "Files (desktop)", "Menu bar (desktop)"])
  expect(titles(true, true)).not.toContain("Menu bar (desktop)")
  const bold = shortcutGroups(true, false)[0]?.items[0]
  expect(bold).toEqual({ keys: ["⌘", "B"], action: "Bold" })
  expect(shortcutGroups(false, false)[0]?.items[0]?.keys).toEqual(["Ctrl", "B"])
  for (const group of shortcutGroups(false, true)) {
    for (const item of group.items) {
      expect(item.keys.length).toBeGreaterThan(0)
      expect(item.keys.every((k) => k !== "" || group.title === "Files (desktop)" || group.title === "App")).toBe(true)
    }
  }
})

test("the unsaved sentence names one document or lists several", () => {
  expect(unsavedMessage(["Thesis"], "Close")).toBe("“Thesis” has changes that aren't saved. Close anyway and lose them?")
  expect(unsavedMessage(["A", "B"], "Quit")).toBe("“A”, “B” have changes that aren't saved. Quit anyway and lose them?")
})

test("the unsaved guard collects each feature's names once and forgets a feature that goes", () => {
  const stopA = addUnsavedSource(() => ["A", "B"])
  const stopB = addUnsavedSource(() => ["B", "C"])
  expect(unsavedNames()).toEqual(["A", "B", "C"])
  stopA()
  expect(unsavedNames()).toEqual(["B", "C"])
  stopB()
  expect(unsavedNames()).toEqual([])
})

test("a title becomes a file name without path characters", () => {
  expect(fileStem("Thesis")).toBe("Thesis")
  expect(fileStem('a/b\\c:d*e?f"g<h>i|j')).toBe("a-b-c-d-e-f-g-h-i-j")
  expect(fileStem("   ")).toBe("Untitled")
  expect(fileStem("")).toBe("Untitled")
})

test("the export formats are PDF, .mycel, HTML and .typ, and only those are accepted back from storage", () => {
  expect(FORMATS.map((f) => f.id)).toEqual(["export-pdf", "export-mycel", "export-html", "export-typst"])
  for (const f of FORMATS) expect(isExportFormat(f.id)).toBe(true)
  expect(isExportFormat("export-docx")).toBe(false)
  expect(isExportFormat(undefined)).toBe(false)
})

test("settings lists every theme once, by family, and the light and dark picks only their scheme", () => {
  const listed = families().flatMap((f) => themeOptions(f.themes).map((o) => o.value))
  expect(listed.sort()).toEqual(THEMES.map((t) => t.id).sort())
  expect(schemeOptions("light").length).toBeGreaterThan(0)
  expect(schemeOptions("light").every((o) => THEMES.find((t) => t.id === o.value)?.scheme === "light")).toBe(true)
  expect(schemeOptions("dark").every((o) => THEMES.find((t) => t.id === o.value)?.scheme === "dark")).toBe(true)
  const system = systemOption(schemeOptions("light")[0]?.value ?? "", schemeOptions("dark")[0]?.value ?? "")
  expect(system.value).toBe("system")
  expect(system.swatch).toHaveLength(4)
  expect(dimReading(0)).toBe("Off")
  expect(dimReading(40)).toBe("40%")
})
