// The preview lane in the running app, with a fake engine and a fake editor
// (`fixture/PreviewFixture.vue`): the pages, the zoom and what is remembered,
// the Follow toggle, the errors chip and the last version that compiled,
// "Compiling…", the document rail (Contents, Files, fold, a narrow pane), and
// the second pane's own engine with open-to-side and Close.
import { expect, open, test } from "nsh/test"
import { KEYS } from "../pane/prefs"
import { NARROW_SIDE } from "../pane/rail"

/** The editor side's width the fixture prints ("side N"). */
const sideWidth = (app: { texts(): string[] }): number =>
  Number((app.texts().find((t) => t.startsWith("side ")) ?? "side 0").slice(5))

const APP = "./fixture/PreviewApp.tsx"
// Wide enough that the editor side is clearly over the rail's 520pt fold line (1280 left it at
// 519.5pt with the sidebar and the split handle: nsh 0.9 rounds that down, 0.8 rounded it up).
const DESKTOP = { platform: "linux", width: 1400, height: 820 } as const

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

test("the status line says how long the last compile took, and gives way to Compiling… and the errors chip", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  // The fake engine's compiles take 1 ms.
  await app.waitFor("Compiled in 1 ms")
  await app.press("id:fx-slow")
  await app.waitFor("id:compiling")
  expect(app.shows("id:compile-status")).toBe(false)
  await app.waitFor("Compiled in 1 ms")
  await app.press("id:fx-bad")
  await app.waitFor("id:errors-chip")
  expect(app.shows("id:compile-status")).toBe(false)
  await app.press("id:fx-good")
  await app.waitFor("Compiled in 1 ms")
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
  expect(sideWidth(app)).toBeGreaterThanOrEqual(NARROW_SIDE)

  await app.press("id:fx-side")
  await app.waitUntil(() => sideWidth(app) > 0 && sideWidth(app) < NARROW_SIDE)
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

/** An in-memory `Pages` file store for the rail's Files actions. */
function fakePages(initial: Record<string, "source" | "asset">) {
  const files = new Map(Object.entries(initial))
  const calls: string[] = []
  const members = {
    "Pages.files": async () => [...files].map(([path, kind]) => ({ path, kind, size: 1 })),
    "Pages.writeFile": async (id: string, path: string, data: Uint8Array) => {
      calls.push(`write ${id} ${path} ${Object.keys(data).length}`)
      files.set(path, /\.(typ|bib)$/.test(path) ? "source" : "asset")
    },
    "Pages.removeFile": async (id: string, path: string) => {
      calls.push(`remove ${id} ${path}`)
      files.delete(path)
    },
  }
  return { members, calls, files }
}
const STORED = { "ch1.typ": "source", "fig.png": "asset", "spare.png": "asset" } as const

test("Add files… writes the picked files to the page, numbers a taken name and lists them", async () => {
  const pages = fakePages(STORED)
  const app = await open(APP, { ...DESKTOP, modules: { "mycel-native": pages.members } })
  await app.waitFor("id:rail-tab")
  await app.press("Files")
  app.onPick(() => [
    { name: "fig.png", data: new Uint8Array([1, 2, 3]) },
    { name: "refs.bib", data: new Uint8Array([4]) },
  ])
  await app.press("id:add-files")
  await app.waitFor("Added 2 files")
  expect(pages.calls).toEqual(["write page-1 fig-2.png 3", "write page-1 refs.bib 1"])
  await app.waitFor("id:file:fig-2.png")
  expect(app.shows("id:file:refs.bib")).toBe(true)
})

test("a cancelled Add files… changes nothing", async () => {
  const pages = fakePages(STORED)
  const app = await open(APP, { ...DESKTOP, modules: { "mycel-native": pages.members } })
  await app.waitFor("id:rail-tab")
  await app.press("Files")
  await app.press("id:add-files")
  await app.wait(200)
  expect(pages.calls).toEqual([])
})

test("deleting a file asks first: Keep leaves it, Delete removes it", async () => {
  const pages = fakePages(STORED)
  const app = await open(APP, { ...DESKTOP, modules: { "mycel-native": pages.members } })
  await app.waitFor("id:rail-tab")
  await app.press("Files")
  await app.press("id:delete:spare.png")
  await app.waitFor("Delete this file?")
  expect(app.texts().some((t) => t.includes("Deleted files can't be brought back with undo."))).toBe(true)
  await app.press("Keep")
  await app.wait(200)
  expect(pages.calls).toEqual([])
  expect(app.shows("id:file:spare.png")).toBe(true)

  await app.press("id:delete:spare.png")
  await app.press("Delete")
  await app.waitFor("Deleted spare.png")
  expect(pages.calls).toEqual(["remove page-1 spare.png"])
  await app.waitUntil(() => !app.shows("id:file:spare.png"))
})

test("deleting a file the document reads warns that it will error where it's used", async () => {
  const pages = fakePages(STORED)
  const app = await open(APP, { ...DESKTOP, modules: { "mycel-native": pages.members } })
  await app.waitFor("id:rail-tab")
  await app.press("Files")
  await app.press("id:delete:fig.png")
  await app.waitFor("Delete this file?")
  expect(app.texts().some((t) => t.includes("The document uses this file; after deleting it, the document shows an error where it's used."))).toBe(true)
  await app.press("Keep")
})

test("Remove unused (N) asks once and removes every file nothing reads", async () => {
  const pages = fakePages(STORED)
  const app = await open(APP, { ...DESKTOP, modules: { "mycel-native": pages.members } })
  await app.waitFor("id:rail-tab")
  await app.press("Files")
  await app.waitFor("id:remove-unused")
  await app.press("id:remove-unused")
  await app.waitFor("Delete 2 files?")
  await app.press("Delete")
  await app.waitFor("Deleted 2 files")
  expect(pages.calls.sort()).toEqual(["remove page-1 ch1.typ", "remove page-1 spare.png"].sort())
})

test("with the preview hidden the page still compiles, after a pause in the typing", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  await app.press("id:view-mode:edit")
  await app.press("id:fx-bad")
  // Not at the usual 150 ms: the full compile waits for a pause.
  await app.wait(500)
  expect(app.shows("id:errors-chip")).toBe(false)
  await app.waitFor("id:errors-chip", { timeout: 4000 })
  // Showing the preview compiles what it waited for at once.
  await app.press("id:fx-good")
  await app.press("id:view-mode:split")
  await app.waitUntil(() => !app.shows("id:errors-chip"), { timeout: 1000 })
})
