// The shell in the running app: the layout commands from the header and the
// keyboard, the second pane, what is remembered, that a pane's content stays
// made while all that changes, the File menu through the registry, and the
// colour theme from storage and the system's appearance.
import { expect, open, test } from "nsh/test"
import { LAYOUT_KEY, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN } from "./layout"
import { THEME_KEY } from "./theme"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const


test("the view mode switches the focused pane's sides without making its content again", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("editor-a made 1")
  await app.waitFor("a split focused")

  await app.press("id:view-mode:preview")
  await app.waitFor("a preview focused")
  expect(app.shows("id:pane:a:editor")).toBe(false)
  expect(app.shows("id:pane:a:preview")).toBe(true)

  await app.press("id:view-mode:edit")
  await app.waitUntil(() => !app.shows("id:pane:a:preview"))
  expect(app.shows("id:pane:a:preview")).toBe(false)
  expect(app.shows("id:pane:a:editor")).toBe(true)

  await app.press("id:view-mode:split")
  await app.waitUntil(() => app.shows("id:pane:a:preview") && app.shows("id:pane:a:editor"))
  expect(app.shows("editor-a made 1")).toBe(true)
  expect(app.shows("editor-a made 2")).toBe(false)
})

test("the sidebar hides and shows from its shortcut and the header, and is remembered", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("Sidebar content")
  expect(app.shows("id:sidebar")).toBe(true)

  await app.keyboard.press("mod+alt+b")
  await app.waitUntil(() => !app.shows("id:sidebar"))
  expect(JSON.parse(app.storage()[LAYOUT_KEY] ?? "{}").sidebarOpen).toBe(false)
  expect(app.shows("editor-a made 1")).toBe(true)

  await app.press("id:toggle-sidebar")
  await app.waitUntil(() => app.shows("id:sidebar"))
  expect(app.shows("editor-a made 2")).toBe(false)

  const again = await open("./fixture/ShellApp.tsx", { ...DESKTOP, storage: { [LAYOUT_KEY]: JSON.stringify({ sidebarOpen: false }) } })
  await again.waitFor("editor-a made 1")
  await again.waitUntil(() => !again.shows("id:sidebar"))
})

test("the second pane opens beside the first with the focus, and the view mode follows the focus", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("editor-a made 1")
  expect(app.shows("id:pane:b")).toBe(false)

  await app.keyboard.press("mod+\\")
  await app.waitFor("editor-b made 1")
  await app.waitFor("b split focused")
  expect(app.shows("a split")).toBe(true)

  // The view mode is the focused pane's: the first keeps its own.
  await app.press("id:view-mode:edit")
  await app.waitUntil(() => !app.shows("id:pane:b:preview"))
  expect(app.shows("id:pane:a:preview")).toBe(true)

  // A press in the first pane gives it the focus.
  await app.press("id:act:a")
  await app.waitFor("a split focused")

  // The split command (Ctrl+\ again) moves the focus between the two panes; it doesn't close one.
  await app.press("id:toggle-split")
  await app.waitUntil(() => app.shows("a split") && !app.shows("a split focused"))
  await app.keyboard.press("mod+\\")
  await app.waitFor("a split focused")
  expect(app.shows("id:pane:b")).toBe(true)
  expect(app.shows("editor-a made 2")).toBe(false)
})

test("the header shows the document's title, status and Save, and the menu bar the registry's File menu", async () => {
  const app = await open("../../App.tsx", DESKTOP)
  await app.waitFor("Welcome to Mycel")
  expect(app.shows("id:title")).toBe(true)
  expect(app.shows("id:save")).toBe(true)
  expect(app.shows("id:shell")).toBe(true)

  await app.press("File")
  await app.waitFor("Save As…")
  expect(app.shows("Open…")).toBe(true)
  expect(app.shows("Open Recent")).toBe(true)
  await app.keyboard.press("escape")
})

test("the header says Offline while there is no network, and going offline and back is announced", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("a split focused")
  expect(app.shows("id:offline")).toBe(false)
  await app.setNetworkState({ kind: "none" })
  await app.waitFor("id:offline")
  await app.waitFor("text:announced: Offline. Edits are saved on this device.")
  await app.setNetworkState({ kind: "wifi" })
  await app.waitUntil(() => !app.shows("id:offline"))
  await app.waitFor("text:announced: Back online.")
})

test("the view toolbar is a toolbar named View mode, Editor, Both and Preview, the focused pane's mode pressed", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("a split focused")
  const bar = app.accessibility("id:view-mode")
  expect(bar?.role).toBe("toolbar")
  expect(bar?.name).toBe("View mode")
  expect(bar?.children.map((c) => [c.name, c.pressed])).toEqual([
    ["Editor", "false"],
    ["Both", "true"],
    ["Preview", "false"],
  ])
  await app.press("id:view-mode:preview")
  await app.waitFor("a preview focused")
  expect(app.accessibility("id:view-mode")?.children.map((c) => c.pressed)).toEqual(["false", "false", "true"])
})

test("the stored theme shows at launch", async () => {
  const app = await open("../../App.tsx", { ...DESKTOP, storage: { [THEME_KEY]: JSON.stringify({ mode: "catppuccin-mocha" }) } })
  await app.waitFor("Welcome to Mycel")
  await app.waitUntil(() => app.viewStyle("id:shell")?.backgroundColor === "#1e1e2eff")
})

test("Match system follows the system's appearance with the light and dark picks", async () => {
  const stored = JSON.stringify({ mode: "system", light: "catppuccin-latte", dark: "catppuccin-frappe" })
  const app = await open("../../App.tsx", { ...DESKTOP, colorScheme: "dark", storage: { [THEME_KEY]: stored } })
  await app.waitFor("Welcome to Mycel")
  await app.waitUntil(() => app.viewStyle("id:shell")?.backgroundColor === "#303446ff")
  await app.setColorScheme("light")
  await app.waitUntil(() => app.viewStyle("id:shell")?.backgroundColor === "#eff1f5ff")
})

test("without a stored theme, Mycel's light and dark follow the system", async () => {
  const app = await open("../../App.tsx", { ...DESKTOP, colorScheme: "light" })
  await app.waitFor("Welcome to Mycel")
  await app.waitUntil(() => app.viewStyle("id:shell")?.backgroundColor === "#f6f5f2ff")
  await app.setColorScheme("dark")
  await app.waitUntil(() => app.viewStyle("id:shell")?.backgroundColor === "#17181bff")
  // The paper stays light, and isn't dimmed unless the setting asks (main's smoke).
  await app.waitFor("id:page-1")
  expect(app.viewStyle("id:page-1")?.backgroundColor).toBe("#ffffffff")
})

test("a press on a control in a pane gives that pane the focus", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("editor-a made 1")
  await app.press("id:toggle-split")
  await app.waitFor("b split focused")
  await app.press("id:act:a")
  await app.waitFor("a split focused")
  await app.press("id:act:b")
  await app.waitFor("b split focused")
})

test("a click in the first pane's editor gives it the focus, so the view mode acts on it", async () => {
  const app = await open("../../App.tsx", DESKTOP)
  await app.waitFor("Writing")
  await app.press("id:toggle-split")
  await app.waitFor("id:pane-empty")
  // A pane with no page is one area: no preview side.
  expect(app.shows("id:pane:b:preview")).toBe(false)
  await app.press("Writing")
  await app.press("id:view-mode:edit")
  await app.waitUntil(() => !app.shows("id:pane:a:preview"))
  expect(app.shows("id:pane-empty")).toBe(true)
})

test("the menu bar has each menu once: NSH adds no Edit or Quit beside the registry's", async () => {
  const app = await open("../../App.tsx", DESKTOP)
  await app.waitFor("Welcome to Mycel")
  for (const title of ["File", "Edit", "View", "Page", "Help"]) expect(app.count(title)).toBe(1)
})

test("each pane's view mode and the widths are what the last launch left", async () => {
  const stored = {
    sidebarOpen: true,
    sidebarWidth: 300,
    split: true,
    firstPaneWidth: 640,
    focused: "a",
    panes: { a: { mode: "preview", editorWidth: null }, b: { mode: "edit", editorWidth: null } },
  }
  const app = await open("./fixture/ShellApp.tsx", { ...DESKTOP, storage: { [LAYOUT_KEY]: JSON.stringify(stored) } })
  await app.waitFor("id:pane:b:editor")
  // The first pane shows only its preview, the second only its editor.
  expect(app.shows("id:pane:a:editor")).toBe(false)
  expect(app.shows("id:pane:a:preview")).toBe(true)
  expect(app.shows("id:pane:b:preview")).toBe(false)
  expect(Math.abs((app.layout("id:sidebar")?.width ?? 0) - 300)).toBeLessThan(12)
  expect(Math.abs((app.layout("id:pane:a")?.width ?? 0) - 640)).toBeLessThan(12)

  // A change of mode is written back for that pane alone.
  await app.press("id:view-mode:split")
  await app.waitUntil(() => JSON.parse(app.storage()[LAYOUT_KEY] ?? "{}").panes?.a?.mode === "split")
  expect(JSON.parse(app.storage()[LAYOUT_KEY] ?? "{}").panes.b.mode).toBe("edit")
})

/** The width of what `selector` names, in points. */
const widthOf = (app: Awaited<ReturnType<typeof open>>, selector: string) => app.layout(selector)?.width ?? 0

test("the divider between the editor and the preview is dragged, remembered and read back", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("editor-a made 1")
  const before = widthOf(app, "id:pane:a:editor")
  await app.drag("label:Resize the editor and the preview", { x: 120, y: 0 })
  const after = widthOf(app, "id:pane:a:editor")
  expect(after).toBeGreaterThan(before + 100)
  expect(JSON.parse(app.storage()[LAYOUT_KEY] ?? "{}").panes.a.editorWidth).toBe(Math.round(after))

  const again = await open("./fixture/ShellApp.tsx", { ...DESKTOP, storage: { [LAYOUT_KEY]: app.storage()[LAYOUT_KEY] ?? "" } })
  await again.waitFor("editor-a made 1")
  expect(Math.abs(widthOf(again, "id:pane:a:editor") - after)).toBeLessThan(2)
})

test("the sidebar is as wide as its edge is dragged, within main's range, and remembered", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("Sidebar content")
  expect(Math.abs(widthOf(app, "id:sidebar") - SIDEBAR_DEFAULT)).toBeLessThan(2)
  // The first handle is the sidebar's edge.
  await app.drag("label:Resize >> nth=0", { x: 80, y: 0 })
  const after = widthOf(app, "id:sidebar")
  expect(after).toBeGreaterThan(SIDEBAR_DEFAULT + 60)
  expect(JSON.parse(app.storage()[LAYOUT_KEY] ?? "{}").sidebarWidth).toBe(Math.round(after))

  await app.drag("label:Resize >> nth=0", { x: 2000, y: 0 })
  expect(widthOf(app, "id:sidebar")).toBeLessThanOrEqual(SIDEBAR_MAX + 1)
  await app.drag("label:Resize >> nth=0", { x: -2000, y: 0 })
  expect(widthOf(app, "id:sidebar")).toBeGreaterThanOrEqual(SIDEBAR_MIN - 1)

  const again = await open("./fixture/ShellApp.tsx", { ...DESKTOP, storage: { [LAYOUT_KEY]: app.storage()[LAYOUT_KEY] ?? "" } })
  await again.waitFor("Sidebar content")
  expect(Math.abs(widthOf(again, "id:sidebar") - widthOf(app, "id:sidebar"))).toBeLessThan(2)
})

test("the divider stops at the sides' minimum widths", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("editor-a made 1")
  await app.drag("label:Resize the editor and the preview", { x: -2000, y: 0 })
  expect(widthOf(app, "id:pane:a:editor")).toBeGreaterThanOrEqual(240)
  await app.drag("label:Resize the editor and the preview", { x: 4000, y: 0 })
  expect(widthOf(app, "id:pane:a:preview")).toBeGreaterThanOrEqual(240)
})

test("the divider between two panes is dragged and remembered", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("editor-a made 1")
  await app.keyboard.press("mod+\\")
  await app.waitFor("editor-b made 1")
  const before = widthOf(app, "id:pane:a")
  await app.drag("label:Resize >> nth=1", { x: 150, y: 0 })
  const after = widthOf(app, "id:pane:a")
  expect(after).toBeGreaterThan(before + 100)
  expect(JSON.parse(app.storage()[LAYOUT_KEY] ?? "{}").firstPaneWidth).toBe(Math.round(after))
})

test("a narrow window shows the focused pane alone and a switch for the other", async () => {
  const app = await open("./fixture/ShellNarrowApp.tsx", { platform: "linux", width: 760, height: 820 })
  await app.waitFor("editor-a made 1")
  await app.keyboard.press("mod+\\")
  await app.waitFor("b split focused")
  await app.waitFor("id:pane-switch")
  expect(app.shows("id:pane:a")).toBe(false)
  expect(app.shows("id:pane:b")).toBe(true)

  await app.press("Alpha")
  await app.waitFor("a split focused")
  expect(app.shows("id:pane:b")).toBe(false)
  expect(app.shows("id:pane:a")).toBe(true)
  // Both panes' content stays made: switching is not closing.
  expect(app.shows("editor-a made 2")).toBe(false)

  // With one pane there is nothing to switch.
  await app.press("id:toggle-split")
  await app.press("Beta")
  await app.waitFor("b split focused")
})

test("a narrow window stacks the sidebar above the workspace, and a wide one puts it back beside", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("Sidebar content")
  const beside = app.layout("id:sidebar")!
  expect(beside.x).toBe(0)
  expect(beside.width).toBeLessThan(500)
  expect(app.shows("id:sidebar-stacked")).toBe(false)

  await app.setViewport(700, 820)
  await app.waitFor("id:sidebar-stacked")
  const sidebar = app.layout("id:sidebar")!
  const pane = app.layout("id:pane:a")!
  // Above the pane, as wide as the window, two fifths of the room under the header.
  expect(sidebar.y + sidebar.height).toBeLessThanOrEqual(pane.y + 1)
  expect(sidebar.width).toBeGreaterThan(650)
  expect(pane.width).toBeGreaterThan(650)
  expect(sidebar.height).toBeLessThan(pane.height)
  expect(app.shows("Sidebar content")).toBe(true)
  // The pane's content stays made: only the sidebar moved.
  expect(app.shows("editor-a made 2")).toBe(false)

  // Hidden in a narrow window too.
  await app.press("id:toggle-sidebar")
  await app.waitUntil(() => !app.shows("id:sidebar"))
  await app.press("id:toggle-sidebar")
  await app.waitFor("id:sidebar")

  await app.setViewport(1280, 820)
  await app.waitUntil(() => !app.shows("id:sidebar-stacked"))
  expect(app.layout("id:sidebar")!.x).toBe(0)
  expect(app.layout("id:sidebar")!.width).toBeLessThan(500)
})

test("a wide window shows both panes and no switch", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("editor-a made 1")
  await app.keyboard.press("mod+\\")
  await app.waitFor("editor-b made 1")
  expect(app.shows("id:pane-switch")).toBe(false)
  expect(app.shows("id:pane:a")).toBe(true)
  expect(app.shows("id:pane:b")).toBe(true)
})

test("the Page actions menu lists the registered page commands in groups and runs the chosen one", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("editor-a made 1")
  await app.press("id:page-actions")
  await app.waitFor("Template options…")
  await app.waitFor("Files…")
  await app.waitFor("Export…")
  await app.waitFor("Delete page…")
  // File-only commands that can't act (Close file) and ones nobody registered (Show in folder) aren't offered.
  expect(app.shows("Close file")).toBe(false)
  expect(app.shows("Show in folder")).toBe(false)
  await app.press("Files…")
  await app.waitFor("ran files")
})

test("the header has Open to the side only while a lane registers it", async () => {
  const app = await open("./fixture/ShellApp.tsx", DESKTOP)
  await app.waitFor("editor-a made 1")
  // The shell registers it itself (it shows the second pane until the pages lane takes over).
  await app.press("id:open-to-side")
  await app.waitFor("b split focused")
  await app.waitUntil(() => app.accessibility("id:open-to-side")?.disabled === true)
})
