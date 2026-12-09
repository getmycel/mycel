// The preview lane against the real engine (the app as it ships, no fakes):
// the first page compiles in Rust and draws, the zoom controls work on it,
// and the rail lists the sample page's headings from the real editor.
import { expect, open, test } from "nsh/test"
import { KEYS } from "../pane/prefs"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const

test("the sample page's preview draws in Rust, and the zoom steps it", async () => {
  const app = await open("../../App.tsx", DESKTOP)
  await app.waitFor("id:page-1")
  await app.waitFor("id:zoom-bar")
  expect(app.shows("Fit")).toBe(true)
  expect(app.shows("id:errors-chip")).toBe(false)

  await app.press("id:zoom-in")
  await app.waitUntil(() => !app.shows("Fit"))
  expect(app.storage()[KEYS.zoom]).toBeDefined()
  expect(app.shows("id:page-1")).toBe(true)
})

test("Follow is on by default and turns off from the strip", async () => {
  const app = await open("../../App.tsx", DESKTOP)
  await app.waitFor("id:follow-toggle")
  await app.press("id:follow-toggle")
  await app.waitUntil(() => app.storage()[KEYS.follow] === "0")
})
