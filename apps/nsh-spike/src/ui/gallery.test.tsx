// Each `ui` control pressed as a user does, in the gallery (`gallery/`): its
// action happens, its overlay opens and closes, and the theme row changes and
// remembers the app's theme.
import { expect, open, test } from "nsh/test"
import { THEME_KEY } from "../shell/theme"
import { DURATION } from "./motion"

const DESKTOP = { platform: "linux", width: 1100, height: 820 } as const
const gallery = () => open("./gallery/GalleryApp.tsx", DESKTOP)

test("a button runs its action; a disabled one doesn't take presses", async () => {
  const app = await gallery()
  await app.press("id:primary")
  await app.waitFor("Pressed 1")
  expect(app.enabled("Disabled")).toBe(false)
})

test("a switch turns on and off", async () => {
  const app = await gallery()
  await app.press("id:follow")
  await app.waitFor("Following")
  await app.press("id:follow")
  await app.waitFor("Not following")
})

test("a segmented control chooses one option", async () => {
  const app = await gallery()
  await app.waitFor("View split")
  await app.press("id:view:preview")
  await app.waitFor("View preview")
  await app.press("id:view:edit")
  await app.waitFor("View edit")
})

test("the action menu opens from its trigger, runs a command and a submenu's", async () => {
  const app = await gallery()
  await app.press("id:actions")
  await app.waitFor("Rename")
  await app.press("Rename")
  await app.waitFor("Chose rename")
  await app.waitUntil(() => !app.shows("Delete page…"))

  await app.press("id:actions")
  await app.press("Export")
  await app.waitFor("PDF")
  await app.press("PDF")
  await app.waitFor("Chose export-pdf")
})

test("the context menu opens on a right click and runs a command", async () => {
  const app = await gallery()
  await app.rightClick("id:context-target")
  await app.waitFor("Delete page…")
  await app.press("Delete page…")
  await app.waitFor("Chose delete")
})

test("a dialog opens, closes from its footer and from Escape", async () => {
  const app = await gallery()
  await app.press("id:open-dialog")
  await app.waitFor("Rename the page")
  await app.press("id:dialog-rename")
  // Its fade out (`base`) passes before it leaves the screen.
  await app.wait(DURATION.slow)
  expect(app.shows("id:dialog")).toBe(false)

  await app.press("id:open-dialog")
  await app.waitFor("Rename the page")
  await app.wait(DURATION.slow)
  await app.keyboard.press("escape")
  // Its fade out (`base`) passes before it leaves the screen.
  await app.wait(DURATION.slow)
  expect(app.shows("id:dialog")).toBe(false)
})

test("a text field checks its value on submit and says how to fix it", async () => {
  const app = await gallery()
  await app.submit("id:name")
  await app.waitFor("Give the page a name.")
  await app.type("id:name", "Notes")
  await app.submit("id:name")
  await app.waitFor("Shown in the sidebar.")
  expect(app.value("id:name")).toBe("Notes")
})

test("the theme row changes the theme at once and remembers it", async () => {
  const app = await open("./gallery/GalleryApp.tsx", { ...DESKTOP, colorScheme: "light" })
  await app.waitUntil(() => app.viewStyle("id:gallery")?.backgroundColor === "#f6f5f2ff")
  await app.press("id:theme:catppuccin-mocha")
  await app.waitUntil(() => app.viewStyle("id:gallery")?.backgroundColor === "#1e1e2eff")
  await app.waitUntil(() => JSON.parse(app.storage()[THEME_KEY] ?? "{}").mode === "catppuccin-mocha")
  await app.press("id:theme:system")
  await app.waitUntil(() => app.viewStyle("id:gallery")?.backgroundColor === "#f6f5f2ff")
})
