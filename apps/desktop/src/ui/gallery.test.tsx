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

test("the action menu takes the arrows, Enter picks, and Escape closes it", async () => {
  const app = await gallery()
  // Opened by a pointer, nothing is highlighted yet: Down goes to the first item, then the second.
  await app.press("id:actions")
  await app.waitFor("Rename")
  await app.keyboard.press("down")
  await app.keyboard.press("down")
  await app.keyboard.press("enter")
  await app.waitFor("Chose star")
  await app.waitUntil(() => !app.shows("Delete page…"))

  await app.press("id:actions")
  await app.waitFor("Rename")
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("Delete page…"))
  expect(app.shows("Chose star")).toBe(true)
})

// Where pressables are focus stops (macOS, the web; not Linux, see PARITY), the ⋯ is reached by
// Tab and opened by Enter with the focus on its first item, as main's: Down then goes to the second.
for (const platform of ["macos", "web"] as const) {
  test(`on ${platform} Tab reaches the action menu, and Enter opens it with its first item focused`, async () => {
    const app = await open("./gallery/GalleryApp.tsx", { ...DESKTOP, platform })
    await app.waitFor("id:actions")
    for (let stop = 0; stop < 40 && !app.shows("text:Rename"); stop++) {
      await app.keyboard.press("tab")
      await app.keyboard.press("enter")
    }
    await app.waitFor("text:Rename")
    await app.keyboard.press("down")
    await app.keyboard.press("enter")
    await app.waitFor("Chose star")
  })
}

// The header's view toolbar is this `Segmented` (a `ToggleGroup`): main's roving toolbar. Tab enters it at
// the chosen option, the arrows move within it, Space picks, and the next Tab leaves it. Where Tab
// moves between views (macOS, the web: NSH's `focusable`), not on Linux.
const viewShown = (app: Awaited<ReturnType<typeof gallery>>) => app.texts().find((t) => t.startsWith("View "))
for (const platform of ["macos", "web"] as const) {
  test(`on ${platform} a segmented control is one Tab stop whose arrows move between its options`, async () => {
    const app = await open("./gallery/GalleryApp.tsx", { ...DESKTOP, platform })
    await app.waitFor("View split")
    for (let stop = 0; stop < 40 && viewShown(app) === "View split"; stop++) {
      await app.keyboard.press("tab")
      await app.keyboard.press("right")
      await app.keyboard.press("space")
    }
    // Entered at the chosen Split (not the first option): Right went to Preview.
    await app.waitFor("View preview")
    await app.keyboard.press("left")
    await app.keyboard.press("space")
    await app.waitFor("View split")
    // One Tab and the group is behind: its arrows no longer move in it.
    await app.keyboard.press("tab")
    await app.keyboard.press("right")
    await app.keyboard.press("space")
    expect(viewShown(app)).toBe("View split")
  })
}

test("a right-click opens the menu at the pointer, not under its target", async () => {
  const app = await gallery()
  const target = app.layout("id:context-target")!
  await app.rightClick("id:context-target")
  await app.waitFor("Rename")
  // The click lands on the target's middle; the menu starts there, inside the target, where a
  // menu anchored to it would start under its bottom edge, at its left.
  const first = app.layout("text:Rename")!
  expect(first.y).toBeLessThan(target.y + target.height)
  expect(first.y).toBeGreaterThanOrEqual(target.y + target.height / 2)
  expect(first.x).toBeGreaterThanOrEqual(target.x + target.width / 2)
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("Rename"))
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
