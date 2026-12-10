// Source mode in the running app: the Blocks | Typst switch and its shortcut
// show the document's Typst and go back, and typing in the source reaches the
// blocks.
import { expect, open, test } from "nsh/test"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const

test("the Blocks | Typst switch shows the source and goes back, as does its shortcut", async () => {
  const app = await open("../../App.tsx", DESKTOP)
  await app.waitFor("Welcome to Mycel")
  await app.waitUntil(() => app.enabled("id:source-switch:a:typst"))

  await app.press("id:source-switch:a:typst")
  await app.waitFor("id:source-editor")
  expect(app.value("id:source-editor") ?? "").toContain("= Welcome to Mycel")
  expect(app.shows("id:editor")).toBe(false)

  await app.press("id:source-switch:a:blocks")
  await app.waitUntil(() => !app.shows("id:source-editor"))
  expect(app.shows("id:editor")).toBe(true)

  await app.keyboard.press("mod+alt+s")
  await app.waitFor("id:source-editor")
  await app.keyboard.press("mod+alt+s")
  await app.waitUntil(() => !app.shows("id:source-editor"))
})

test("typing in the source reaches the blocks", async () => {
  const app = await open("../../App.tsx", DESKTOP)
  await app.waitFor("Welcome to Mycel")
  await app.waitUntil(() => app.enabled("id:source-switch:a:typst"))
  await app.press("id:source-switch:a:typst")
  await app.waitFor("id:source-editor")

  await app.type("id:source-editor", "\n\nTyped in the source.\n")
  await app.waitUntil(() => (app.value("id:source-editor") ?? "").includes("Typed in the source."))
  // Back to blocks: the typed text is synced first.
  await app.press("id:source-switch:a:blocks")
  await app.waitUntil(() => !app.shows("id:source-editor"))
  await app.waitFor("Typed in the source.")
})
