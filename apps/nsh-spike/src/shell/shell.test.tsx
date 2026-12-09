// The shell in the running app: the layout commands from the header and the
// keyboard, the second pane, what is remembered, that a pane's content stays
// made while all that changes, the File menu through the registry, and the
// colour theme from storage and the system's appearance.
import { expect, open, test } from "nsh/test"
import { LAYOUT_KEY } from "./layout"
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
