// The preview and rail against the real block editor, the real engine and the
// real bridge (`fixture/PanesFixture.vue`): a click on a page selects its
// block, the caret is shown in the preview and followed, and the rail's
// headings reveal their blocks.
import { expect, open, test } from "nsh/test"

const APP = "./fixture/PanesApp.tsx"
// Wide enough that the editor side is clearly over the rail's 520pt fold line (1280 left it at
// 519.5pt with the sidebar and the split handle: nsh 0.9 rounds that down, 0.8 rounded it up).
const DESKTOP = { platform: "linux", width: 1400, height: 820 } as const

type App = Awaited<ReturnType<typeof open>>

/** What the fixture's text `id` says after `prefix`. */
const said = (app: App, prefix: string): string => (app.texts().find((t) => t.startsWith(prefix)) ?? "").slice(prefix.length)

/** Waits until the first pane's caret is in the block at `path`. */
const caretIn = (app: App, path: string) => app.waitUntil(() => said(app, "caret a ").startsWith(`${path} `))

/** Presses the preview where the fixture says "second paragraph" starts. */
async function clickSecondParagraph(app: App) {
  await app.press("id:fx-where-second")
  await app.waitUntil(() => said(app, "where ") !== "" )
  const [page, x, y, width] = said(app, "where ").split(" ").map(Number)
  expect(page).toBe(0)
  const shown = app.layout("id:page-1")
  const scale = (shown?.width ?? 0) / (width ?? 1)
  // The engine gives the line's baseline: a point just above it is on the text.
  await app.press("id:page-1", { position: { x: ((x ?? 0) + 8) * scale, y: ((y ?? 0) - 4) * scale } })
}

test("a click on the preview selects the block under it in the editor", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  await app.waitFor("id:contents-entry:2")
  await clickSecondParagraph(app)
  // "second paragraph" is the fourth block: the caret goes into it.
  await caretIn(app, "3")
})

test("Ctrl+Alt+P marks the caret's place in the preview, and the mark fades", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  await clickSecondParagraph(app)
  await caretIn(app, "3")
  expect(app.shows("id:caret-marker")).toBe(false)
  await app.press("id:fx-show-caret")
  await app.waitFor("id:caret-marker")
  await app.waitUntil(() => !app.shows("id:caret-marker"), { timeout: 4000 })
})

test("the rail lists the real headings; an entry selects its block and the preview follows the caret there", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:contents-entry:34")
  expect(app.shows("Alpha")).toBe(true)
  expect(app.shows("Beta")).toBe(true)
  expect(app.shows("Gamma")).toBe(true)
  expect(Number(said(app, "preview a "))).toBe(0)

  await app.press("id:contents-entry:34")
  await caretIn(app, "34")
  // Gamma is on a later page: the preview scrolls to it once the caret rests.
  await app.waitUntil(() => Number(said(app, "preview a ")) > 100, { timeout: 4000 })
  expect(app.accessibility("id:contents-entry:34")?.selected).toBe(true)
  expect(app.accessibility("id:contents-entry:0")?.selected).toBe(false)
})

/** The first editor's scroll as the bridge says it: `[offset, viewport, content]`. */
async function editorScroll(app: App): Promise<number[]> {
  await app.press("id:fx-measure")
  return said(app, "probe ").split(" ").map(Number)
}

/** Measures until `ok`, for about three seconds: the editor reports its scroll only when asked. */
async function scrollUntil(app: App, ok: (scroll: number[]) => boolean): Promise<number[]> {
  let latest: number[] = []
  for (let i = 0; i < 30; i++) {
    latest = await editorScroll(app)
    if (ok(latest)) return latest
    await app.wait(100)
  }
  throw new Error(`the editor never scrolled as expected; it is at ${latest.join(" ")}`)
}

test("the editor reports how far it is scrolled, and scrolls on request", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  const [start, viewport, content] = await editorScroll(app)
  expect(start).toBe(0)
  expect(content ?? 0).toBeGreaterThan((viewport ?? 0) * 2)

  await app.scroll("id:editor", 300)
  await scrollUntil(app, ([offset]) => (offset ?? 0) > 0)
  console.log("SCROLLED BY WHEEL", (await editorScroll(app))[0])

  await app.press("id:fx-scroll-400")
  await scrollUntil(app, ([offset]) => offset === 400)
  await app.press("id:fx-scroll-0")
  await scrollUntil(app, ([offset]) => offset === 0)
})

test("Follow lines the preview up with the editor's scroll, and leaves it where it is when off", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  expect(Number(said(app, "preview a "))).toBe(0)
  await app.press("id:fx-scroll-400")
  await app.waitUntil(() => Number(said(app, "preview a ")) > 50, { timeout: 4000 })

  await app.press("id:follow-toggle")
  const before = Number(said(app, "preview a "))
  await app.press("id:fx-scroll-0")
  await scrollUntil(app, ([offset]) => offset === 0)
  await app.wait(600)
  expect(Number(said(app, "preview a "))).toBe(before)

  // Back on, it lines up at once.
  await app.press("id:follow-toggle")
  await app.waitUntil(() => Number(said(app, "preview a ")) < before, { timeout: 4000 })
})

test("the rail marks the heading the reader is at as the editor scrolls", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:contents-entry:34")
  expect(app.accessibility("id:contents-entry:0")?.selected).toBe(true)
  await app.press("id:fx-scroll-end")
  await app.waitUntil(() => app.accessibility("id:contents-entry:34")?.selected === true, { timeout: 4000 })
  expect(app.accessibility("id:contents-entry:0")?.selected).toBe(false)
  await app.press("id:fx-scroll-0")
  await app.waitUntil(() => app.accessibility("id:contents-entry:0")?.selected === true, { timeout: 4000 })
})

/** How many texts on screen are exactly `text` (one per editor showing it). */
const holding = (app: App, text: string) => app.texts().filter((t) => t === text).length

test("two panes on one page: an edit in either shows in both and is written once", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  await app.press("id:fx-side")
  await app.waitFor("id:pane:b:editor")
  await app.waitUntil(() => holding(app, "first paragraph") === 2, { timeout: 4000 })
  const before = Number(said(app, "writes "))

  await app.type("id:pane:a:editor >> id:editor", "Q")
  await app.waitUntil(() => holding(app, "QAlpha") === 2, { timeout: 4000 })
  await app.wait(300)
  // One keystroke, one write (a longer `type` can reach the editor as several changes):
  // the other editor's copy was not written back as an edit of its own.
  expect(Number(said(app, "writes ")) - before).toBe(1)

  // And the other way round.
  await app.type("id:pane:b:editor >> id:editor", "K")
  await app.waitUntil(() => holding(app, "KQAlpha") === 2, { timeout: 4000 })
  await app.wait(300)
  expect(Number(said(app, "writes ")) - before).toBe(2)
})

test("the rail's Contents shows the numbers Typst printed before the headings", async () => {
  const app = await open("./fixture/PanesNumberedApp.tsx", DESKTOP)
  // The set rule is the first block: Alpha is block 1, Beta 3, Gamma 35.
  await app.waitFor("id:contents-entry:35")
  await app.waitFor("id:contents-entry:3")
  await app.waitUntil(() => app.texts().includes("1.1"), { timeout: 6000 })
  expect(app.texts().filter((t) => ["1", "1.1", "2"].includes(t))).toEqual(["1", "1.1", "2"])
  // Choosing a numbered entry still selects its block.
  await app.press("id:contents-entry:35")
  await caretIn(app, "35")
})

test("opening a selected block's source and closing it leaves the preview where it was", async () => {
  const app = await open(APP, DESKTOP)
  await app.waitFor("id:page-1")
  await app.press("id:editor >> text:Filler paragraph 12 runs on long enough that the page fills up and the editor has plenty to scroll through.")
  await app.keyboard.press("end")
  await app.type("id:editor", "\n")
  await app.paste("id:editor", { text: "#figure(table(columns: 2, [Alpha cell], [Beta cell]), caption: [Tabled]) <tab-x>\n\nSee @tab-x." })
  await app.waitFor("id:block-render", { timeout: 10_000 })
  await app.wait(1500)
  const rest = Number(said(app, "preview a "))
  expect(rest).toBeGreaterThan(100)
  // A selected block has no caret head: it was read as the document's start, and the preview went there.
  const seen: number[] = []
  const watchFor = async (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      seen.push(Number(said(app, "preview a ")))
      await app.wait(50)
    }
  }
  await app.press("id:block-render")
  await watchFor(1000)
  await app.keyboard.press("escape")
  await watchFor(1000)
  expect(Math.min(...seen)).toBeGreaterThan(rest - 100)
})
