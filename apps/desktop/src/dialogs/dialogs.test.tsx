// The dialogs as a user meets them: the palette and its keys, Settings and the
// theme it changes, the shortcuts list, About, Export and the format it
// remembers, the unsaved-changes question, and a toast.
import { expect, open, test } from "nsh/test"
import { THEME_KEY } from "../shell/theme"
import { EXPORT_KEY } from "./exports"
import { TOAST_MS } from "./toasts"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const
/** The palette's search field. */
const SEARCH = "label:Find a command or page"
const fixture = (extra: object = {}) => open("./fixture/DialogsApp.tsx", { ...DESKTOP, ...extra })

test("Ctrl+P opens the palette, typing finds commands and pages, Enter runs the first", async () => {
  const app = await fixture()
  await app.keyboard.press("mod+p")
  await app.waitFor("Find a command or page…")
  await app.waitFor("Settings…")
  expect(app.shows("Thesis intro")).toBe(false)

  await app.type(SEARCH, "thesis")
  await app.waitFor("Thesis intro")
  await app.waitFor("Drafts")
  expect(app.shows("Shopping list")).toBe(false)
  await app.keyboard.press("enter")
  await app.waitFor("opened p1")
  await app.waitUntil(() => !app.shows("id:palette-list"))
})

test("a command chosen in the palette runs and its dialog takes the palette's place", async () => {
  const app = await fixture()
  await app.keyboard.press("mod+p")
  await app.type(SEARCH, "keyboard")
  await app.keyboard.press("enter")
  await app.waitFor("Keyboard shortcuts")
  await app.waitFor("Formatting")
  expect(app.shows("id:palette-list")).toBe(false)
  await app.press("id:shortcuts-close")
  await app.waitUntil(() => !app.shows("id:shortcuts-close"))
})

test("Escape closes the palette", async () => {
  const app = await fixture()
  await app.keyboard.press("mod+p")
  await app.waitFor("Find a command or page…")
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("id:palette-list"))
})

test("Settings opens from Ctrl+, and a chosen theme is remembered", async () => {
  const app = await fixture()
  await app.keyboard.press("mod+,")
  await app.waitFor("Appearance")
  await app.waitFor("Match system")
  await app.press("id:theme-Catppuccin:catppuccin-mocha")
  await app.waitUntil(() => (app.storage()[THEME_KEY] ?? "").includes("catppuccin-mocha"))
  expect(JSON.parse(app.storage()[THEME_KEY] ?? "{}").mode).toBe("catppuccin-mocha")
  await app.press("id:settings-close")
  await app.waitUntil(() => !app.shows("id:settings-close"))
})

test("Match system shows the two picks, and the preview dim is changed from its slider", async () => {
  const app = await fixture({ storage: { [THEME_KEY]: JSON.stringify({ mode: "catppuccin-mocha" }) } })
  await app.keyboard.press("mod+,")
  await app.waitFor("Appearance")
  expect(app.shows("id:theme-light")).toBe(false)
  await app.press("id:theme-system:system")
  await app.waitFor("When the system is light")
  await app.waitFor("When the system is dark")
  expect(app.shows("id:preview-dim")).toBe(true)
  await app.waitFor("Off")
})

test("About names the version", async () => {
  const app = await fixture()
  await app.keyboard.press("mod+p")
  await app.type(SEARCH, "about")
  await app.keyboard.press("enter")
  await app.waitFor("About Mycel")
  await app.waitFor("id:about-version")
  await app.press("id:about-close")
  await app.waitUntil(() => !app.shows("id:about-close"))
})

test("Export opens on PDF, takes another format, remembers it and says why the export failed", async () => {
  const app = await fixture()
  await app.press("id:export")
  await app.waitFor("Web page (.html)")
  await app.waitFor("Typst source (.typ)")
  await app.press("id:export-format:export-html")
  await app.press("id:export-go")
  await app.waitUntil(() => !app.shows("id:export-go"))
  expect(JSON.parse(app.storage()[EXPORT_KEY] ?? "null")).toBe("export-html")
  // HTML is made in Rust; the headless runner has no save dialog, and a failure is said in a toast, not thrown.
  await app.waitFor("Couldn't export: this platform has no file dialogs, file manager or trash")
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("Couldn't export: this platform has no file dialogs, file manager or trash"))

  await app.press("id:export")
  await app.waitFor("Web page (.html)")
  expect(app.accessibility("id:export-format:export-html")?.checked).toBe("true")
})

test("closing with an unsaved document asks first, and Keep editing leaves the window", async () => {
  const app = await fixture()
  await app.press("id:close")
  await app.waitFor("Unsaved changes")
  await app.waitFor("“Thesis” has changes that aren't saved. Close anyway and lose them?")
  await app.press("id:prompt-cancel")
  await app.waitUntil(() => !app.shows("Unsaved changes"))
  expect(app.shows("id:opened")).toBe(true)
})

test("Close anyway closes the window", async () => {
  const app = await fixture()
  await app.press("id:close")
  await app.waitFor("Unsaved changes")
  await app.press("id:prompt-ok")
  await app.waitUntil(() => !app.windowIds().includes("main"))
})

test("a toast appears over the window and Escape dismisses it", async () => {
  const app = await fixture()
  await app.press("id:toast")
  await app.waitFor("Exported PDF")
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("Exported PDF"))
})

test("a toast goes after its time, and an error stays twice as long", async () => {
  const app = await fixture({ clock: {} })
  await app.press("id:toast")
  await app.waitFor("Exported PDF")
  await app.press("id:toast-error")
  await app.waitFor("Export failed")
  await app.wait(TOAST_MS + 500)
  await app.waitUntil(() => !app.shows("Exported PDF"))
  expect(app.shows("Export failed")).toBe(true)
  await app.wait(TOAST_MS)
  await app.waitUntil(() => !app.shows("Export failed"))
})

test("a toast is an alert, so screen readers read it as it shows (main announces each notice)", async () => {
  const app = await fixture()
  await app.press("id:toast")
  await app.waitFor("Exported PDF")
  expect(app.shows("role:alert[Exported PDF]")).toBe(true)
})

test("the export dialog opens on the format chosen last time", async () => {
  const app = await fixture({ storage: { [EXPORT_KEY]: JSON.stringify("export-html") } })
  // Read at start; the dialog is opened after it.
  await app.wait(200)
  await app.press("id:export")
  await app.waitFor("Web page (.html)")
  expect(app.accessibility("id:export-format:export-html")?.checked).toBe("true")
  expect(app.accessibility("id:export-format:export-pdf")?.checked).toBe("false")
})

test("a press on a toast dismisses it", async () => {
  const app = await fixture()
  await app.press("id:toast")
  await app.waitFor("Exported PDF")
  await app.press("id:toast-text:toast-0")
  await app.waitUntil(() => !app.shows("Exported PDF"))
})

test("a toast takes presses only on its card: what is beside it at the top of the window still works", async () => {
  const app = await fixture()
  await app.press("id:toast")
  await app.waitFor("Exported PDF")
  // The Toast button (full width) is in the band the toast's overlay spans; its start is beside the card.
  const button = app.layout("id:toast")!
  const card = app.layout("id:toasts")!
  expect(button.y).toBeLessThan(card.y + card.height)
  expect(button.x + 10).toBeLessThan(card.x)
  await app.press("id:toast", { position: { x: 10, y: button.height / 2 } })
  await app.waitUntil(() => app.texts().filter((t) => t === "Exported PDF").length === 2)
})

test("with no document shown (no page open), Export is off and its command opens nothing", async () => {
  const app = await fixture()
  await app.waitFor("can export")
  await app.press("id:hide-document")
  await app.waitFor("nothing to export")
  await app.press("id:export")
  await app.wait(300)
  expect(app.shows("Web page (.html)")).toBe(false)
})
