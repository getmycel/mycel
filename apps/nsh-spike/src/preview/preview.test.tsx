// The preview lane in the running app, with a fake engine and a fake editor
// (`fixture/PreviewFixture.vue`): the pages, the zoom and what is remembered,
// the Follow toggle, the errors chip and the last version that compiled,
// "Compiling…", the document rail (Contents, Files, fold, a narrow pane), and
// the second pane's own engine with open-to-side and Close.
import { expect, open, test } from "nsh/test"
import { KEYS } from "../pane/prefs"

const APP = "./fixture/PreviewApp.tsx"
const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const

test("the compiled page shows, with the zoom controls once there is one", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  expect(app.shows("id:zoom-bar")).toBe(true)
  expect(app.shows("id:zoom-level")).toBe(true)
  expect(app.shows("Fit")).toBe(true)
})

test("zooming in compiles at the wider size and is remembered; Fit goes back", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")

  await app.press("id:zoom-in")
  await app.waitUntil(() => !app.shows("Fit"))
  const stored = app.storage()[KEYS.zoom]
  expect(stored).toBeDefined()
  expect(app.shows("id:page-1")).toBe(true)

  await app.press("id:zoom-level")
  await app.waitFor("Fit")
  expect(app.storage()[KEYS.zoom] ?? null).toBe(null)
})

test("a remembered zoom is what a new window starts with", async () => {
  const app = await open(APP, { ...DESKTOP, storage: { [KEYS.zoom]: "0.5" } })
  await app.waitFor("id:page-1")
  await app.waitFor("50%")
})

test("the Follow toggle is remembered, and shows only with both sides", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:follow-toggle")
  await app.press("id:follow-toggle")
  await app.waitUntil(() => app.storage()[KEYS.follow] === "0")

  await app.press("id:view-mode:edit")
  await app.waitUntil(() => !app.shows("id:follow-toggle"))
})

test("a failed compile keeps the last page, shows an errors chip and says so", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  expect(app.shows("id:errors-chip")).toBe(false)

  await app.press("id:fx-bad")
  await app.waitFor("id:errors-chip")
  await app.waitFor("1 error")
  await app.waitFor("Showing the last version that compiled")
  expect(app.shows("id:page-1")).toBe(true)
  expect(app.shows("unknown variable")).toBe(true)

  await app.press("id:fx-good")
  await app.waitUntil(() => !app.shows("id:errors-chip"))
  expect(app.shows("Showing the last version that compiled")).toBe(false)
})

test("the errors chip selects the first error's block in the editor", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  await app.press("id:fx-bad")
  await app.waitFor("id:errors-chip")
  await app.press("id:errors-chip")
  await app.waitFor("revealed 0")
})

test("a slow compile says Compiling… after a moment, and the page comes back", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  expect(app.shows("id:compiling")).toBe(false)
  await app.press("id:fx-slow")
  await app.waitFor("id:compiling")
  await app.waitUntil(() => !app.shows("id:compiling"))
  expect(app.shows("id:page-1")).toBe(true)
})

test("the rail lists the headings, and pressing one selects its block", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:rail")
  await app.waitFor("id:contents-entry:1")
  expect(app.shows("Intro")).toBe(true)
  expect(app.shows("Results")).toBe(true)
  await app.press("id:contents-entry:2")
  await app.waitFor("revealed 2")
})

test("the Files tab lists the files and badges those nothing reads", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:rail-tab")
  await app.waitFor("id:unused-badge")
  expect(app.shows("2 unused")).toBe(true)
  await app.press("Files")
  await app.waitFor("id:file:fig.png")
  expect(app.shows("id:unused:spare.png")).toBe(true)
  expect(app.shows("id:unused:fig.png")).toBe(false)
})

test("the rail folds to a strip that opens it again, and the fold is remembered", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:rail-fold")
  await app.press("id:rail-fold")
  await app.waitFor("id:rail-open:contents")
  expect(app.storage()[KEYS.railFolded]).toBe("1")
  expect(app.shows("id:contents-list")).toBe(false)

  await app.press("id:rail-open:contents")
  await app.waitFor("id:contents-list")
  expect(app.storage()[KEYS.railFolded]).toBe("0")

  const again = await open(APP, { ...DESKTOP, storage: { [KEYS.railFolded]: "1" } })
  await again.waitFor("id:rail-open:contents")
})

test("beside a narrow editor (two panes) the rail shows folded, and opening it there is kept until the side is wide again", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:contents-list")
  expect(app.shows("side 520")).toBe(true)

  await app.press("id:fx-side")
  await app.waitFor("side 260")
  await app.waitFor("id:rail-open:contents")
  expect(app.shows("id:contents-list")).toBe(false)
  // Folding beside a narrow side isn't the remembered choice.
  expect(app.storage()[KEYS.railFolded]).toBeUndefined()

  await app.press("id:rail-open:contents")
  await app.waitFor("id:contents-list")
  expect(app.storage()[KEYS.railFolded]).toBeUndefined()
})

test("open to the side shows the page in a second pane on an engine of its own, and Close puts it away", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  expect(app.shows("id:pane:b")).toBe(false)

  await app.press("id:fx-side")
  await app.waitFor("id:pane:b")
  await app.waitFor("id:pane-close:b")
  await app.waitUntil(() => app.shows("engines 1,16"))
  expect(app.shows("id:pane-title:a")).toBe(true)

  await app.press("id:pane-close:b")
  await app.waitUntil(() => !app.shows("id:pane:b"))
})
