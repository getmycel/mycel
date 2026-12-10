// The rail's knowledge of the editor (headings as the document changes, the
// current heading as it scrolls, a chosen heading holding), where a narrow
// pane folds it, and which page each pane shows.
import { expect, test } from "nsh/test"
import { fakeBridge, sleep } from "../preview/fake"
import { PANES_KEY, parsePanePages } from "./panes"
import { parseFolded, parseFollow, parseRailTab, parseRailWidth, RAIL_WIDTH } from "./prefs"
import { NARROW_SIDE, OUTLINE_DELAY, PIN_HOLD, SPY_DELAY, askForFiles, createRail, filesAskOf, shownFolded, takeFilesAsk } from "./rail"

const heading = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] })
const doc = (...content: unknown[]) => JSON.stringify({ type: "doc", content })

test("the rail reads the headings when it is attached and again after the document rests", async () => {
  const fake = fakeBridge()
  fake.state.blocks = doc(heading(1, "One"))
  const rail = createRail()
  rail.attach(fake.bridge)
  expect(rail.outline.value.map((e) => e.text)).toEqual(["One"])

  fake.state.blocks = doc(heading(1, "One"), heading(2, "Two"))
  fake.changed()
  fake.changed()
  expect(rail.outline.value.length).toBe(1)
  await sleep(OUTLINE_DELAY + 60)
  expect(rail.outline.value.map((e) => e.text)).toEqual(["One", "Two"])
  rail.dispose()
})

test("scrolling the editor moves the current heading", async () => {
  const fake = fakeBridge()
  fake.state.blocks = doc(heading(1, "One"), heading(1, "Two"))
  fake.state.places = [
    { path: [0], text: "", top: 0, height: 100 },
    { path: [1], text: "", top: 600, height: 100 },
  ]
  const rail = createRail()
  rail.attach(fake.bridge)
  await sleep(10)
  expect(rail.active()).toBe("0")
  fake.state.scroll = { offset: 500, viewport: 400, content: 1500 }
  fake.scrolled()
  await sleep(SPY_DELAY + 60)
  expect(rail.active()).toBe("1")
  rail.dispose()
})

test("a chosen heading stays current until the reader scrolls on their own", async () => {
  let clock = 0
  const fake = fakeBridge()
  fake.state.blocks = doc(heading(1, "One"), heading(1, "Two"))
  const rail = createRail({ now: () => clock })
  rail.attach(fake.bridge)
  const [, two] = rail.outline.value
  if (!two) throw new Error("no second heading")
  await rail.jump(two)
  expect(fake.log).toEqual(["reveal 1"])
  expect(rail.active()).toBe("1")

  clock += 100
  fake.scrolled()
  await sleep(SPY_DELAY + 40)
  expect(rail.active()).toBe("1")

  clock += PIN_HOLD + 10
  fake.scrolled()
  await sleep(SPY_DELAY + 40)
  expect(rail.active()).toBe("0")
  rail.dispose()
})

test("detaching drops the headings and the listeners", () => {
  const fake = fakeBridge()
  fake.state.blocks = doc(heading(1, "One"))
  const rail = createRail()
  rail.attach(fake.bridge)
  expect(fake.listening()).toBeGreaterThan(0)
  rail.attach(null)
  expect(rail.outline.value).toEqual([])
  expect(fake.listening()).toBe(0)
})

test("the rail folds beside a narrow editor unless it was opened there, and a remembered fold holds", () => {
  expect(NARROW_SIDE).toBeGreaterThan(0)
  expect(shownFolded(null, false, false)).toBe(false)
  expect(shownFolded(null, true, false)).toBe(true)
  expect(shownFolded(null, true, true)).toBe(false)
  expect(shownFolded(true, false, false)).toBe(true)
  expect(shownFolded(false, true, false)).toBe(true)
})

test("what the rail remembers reads back, and what is unreadable falls back", () => {
  expect(parseFolded("1")).toBe(true)
  expect(parseFolded("0")).toBe(false)
  expect(parseFolded(null)).toBe(null)
  expect(parseRailTab("files")).toBe("files")
  expect(parseRailTab("x")).toBe("contents")
  expect(parseFollow("0")).toBe(false)
  expect(parseFollow(null)).toBe(true)
  expect(parseRailWidth("9999")).toBe(RAIL_WIDTH.max)
  expect(parseRailWidth("nope")).toBe(RAIL_WIDTH.initial)
})

test("the panes' pages read back, and anything unreadable is nothing shown", () => {
  expect(PANES_KEY).toBe("mycel:nsh-panes")
  expect(parsePanePages(JSON.stringify({ a: "p1", b: "p2" }))).toEqual({ a: "p1", b: "p2" })
  expect(parsePanePages(JSON.stringify({ a: 3, b: "" }))).toEqual({ a: null, b: null })
  expect(parsePanePages("garbage")).toEqual({ a: null, b: null })
  expect(parsePanePages(null)).toEqual({ a: null, b: null })
})

test("a Files… ask is acted on once, and stays about the page it named", () => {
  expect(filesAskOf("z")).toBeUndefined()
  expect(takeFilesAsk("z")).toBeNull()
  askForFiles("z", "p1")
  expect(filesAskOf("z")?.page).toBe("p1")
  // A rail made again must not open itself again.
  expect(takeFilesAsk("z")?.page).toBe("p1")
  expect(takeFilesAsk("z")).toBeNull()
  // Asking again is a new ask, and the page it names replaces the old one.
  askForFiles("z", "p2")
  expect(filesAskOf("z")?.page).toBe("p2")
  expect(takeFilesAsk("z")?.page).toBe("p2")
  // Each pane has its own.
  expect(filesAskOf("y")).toBeUndefined()
})
