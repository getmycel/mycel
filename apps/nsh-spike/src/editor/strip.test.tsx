// The editor strip in the running app: the editor zoom beside the
// Blocks | Typst switch (main's `ZoomBar` labelled "Editor zoom").
import { expect, open, test } from "nsh/test"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const

test("the editor strip's zoom steps the editor and its level puts 100% back", async () => {
  const app = await open("../../App.tsx", DESKTOP)
  await app.waitFor("Welcome to Mycel")
  await app.waitFor("id:editor-zoom:a")
  await app.waitUntil(() => app.shows("id:editor-zoom-level"))
  expect(app.shows("id:editor-zoom:a >> text:100%")).toBe(true)
  await app.press("id:editor-zoom-in")
  await app.waitUntil(() => app.shows("id:editor-zoom:a >> text:110%"))
  await app.press("id:editor-zoom-out")
  await app.press("id:editor-zoom-out")
  await app.waitUntil(() => app.shows("id:editor-zoom:a >> text:90%"))
  await app.press("id:editor-zoom-level")
  await app.waitUntil(() => app.shows("id:editor-zoom:a >> text:100%"))
})

test("the editor zoom hides while the pane shows its Typst", async () => {
  const app = await open("../../App.tsx", DESKTOP)
  await app.waitFor("Welcome to Mycel")
  await app.waitUntil(() => app.enabled("id:source-switch:a:typst"))
  expect(app.shows("id:editor-zoom:a")).toBe(true)
  await app.press("id:source-switch:a:typst")
  await app.waitFor("id:source-editor")
  await app.waitUntil(() => !app.shows("id:editor-zoom:a"))
  await app.press("id:source-switch:a:blocks")
  await app.waitFor("id:editor-zoom:a")
})
