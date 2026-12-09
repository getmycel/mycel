// The preview's jumps with a fake engine and a fake editor: a click on a page
// reveals its block (with the text before the click), the caret's place shows
// in the preview, the editor's scrolling lines the preview up while Follow is
// on, and the first error's block is selected.
import { expect, test } from "nsh/test"
import type { ViewMode } from "../shell/layout"
import { DOC_FILE, FOLLOW_DELAY, QUIET, SCROLL_IDLE, createJumps, pageLinkId } from "./jump"
import { fakeBridge, fakePort, serialized, sleep } from "./fake"
import { setEnginePort } from "./port"
import { createPreviewSession } from "./session"

/** Source `# Title\nBody text\n`: block [0] is the heading, [1] the paragraph. */
const SOURCE = "= Title\nBody text\n"
const spans = (): ReturnType<typeof serialized> => serialized(SOURCE, [[[0], 0, 8], [[1], 8, 18]])

function setup(
  options: {
    mode?: ViewMode
    follow?: boolean
    port?: Parameters<typeof fakePort>[0]
    withBridge?: boolean
    source?: (file: string, offset: number) => boolean
  } = {},
) {
  const fake = fakePort({ serialize: async () => spans(), ...options.port })
  setEnginePort(fake.port)
  const bridge = fakeBridge()
  const session = createPreviewSession({ engine: () => 3, port: () => fake.port, delay: 5, pixelRatio: () => 1 })
  const scrolls: number[] = []
  session.view.value = { scrollTo: (offset) => void scrolls.push(offset) }
  session.placePage(0, { top: 24, left: 100, width: 600, height: 800 })
  const opened: string[] = []
  let mode: ViewMode = options.mode ?? "split"
  const jumps = createJumps({
    session,
    bridge: () => (options.withBridge === false ? null : bridge.bridge),
    mode: () => mode,
    follow: () => options.follow ?? true,
    openPage: (id) => void opened.push(`page ${id}`),
    openUrl: (url) => void opened.push(`url ${url}`),
    showPreview: () => void (mode = "split"),
    source: options.source,
  })
  return { ...fake, bridge, session, scrolls, opened, jumps, mode: () => mode }
}

test("a link to a page opens it, any other link opens outside", () => {
  expect(pageLinkId("mycel://page/abc?x=1")).toBe("abc")
  expect(pageLinkId("https://example.com")).toBeUndefined()
})

test("clicking a page reveals the block under it, with the text before the click", async () => {
  const t = setup({ port: { jumpFromClick: async () => ({ type: "file", file: DOC_FILE, offset: 12 }) } })
  await t.jumps.click(0, 10, 10)
  expect(t.bridge.log).toEqual(["reveal 1 \"Body\""])
})

test("clicking outside the page's file or without an editor does nothing", async () => {
  const other = setup({ port: { jumpFromClick: async () => ({ type: "file", file: "/lib.typ", offset: 1 }) } })
  await other.jumps.click(0, 1, 1)
  expect(other.bridge.log).toEqual([])

  const none = setup({ withBridge: false, port: { jumpFromClick: async () => ({ type: "file", file: DOC_FILE, offset: 1 }) } })
  await none.jumps.click(0, 1, 1)
  expect(none.bridge.log).toEqual([])
})

test("clicking a link opens a page inside the app and a URL outside", async () => {
  const a = setup({ port: { jumpFromClick: async () => ({ type: "url", url: "mycel://page/p1" }) } })
  await a.jumps.click(0, 1, 1)
  const b = setup({ port: { jumpFromClick: async () => ({ type: "url", url: "https://example.com" }) } })
  await b.jumps.click(0, 1, 1)
  expect(a.opened).toEqual(["page p1"])
  expect(b.opened).toEqual(["url https://example.com"])
})

test("a click that reveals a block shows the editor side when it was hidden", async () => {
  const t = setup({ mode: "preview", port: { jumpFromClick: async () => ({ type: "file", file: DOC_FILE, offset: 2 }) } })
  await t.jumps.click(0, 1, 1)
  expect(t.mode()).toBe("split")
  expect(t.bridge.log[0]).toBe("reveal 0 \"= \"")
})

test("a click that finds nothing (Rust can't say yet) does nothing", async () => {
  const t = setup({ port: { serialize: async () => null, jumpFromClick: async () => ({ type: "file", file: DOC_FILE, offset: 2 }) } })
  await t.jumps.click(0, 1, 1)
  expect(t.bridge.log).toEqual([])
})

test("show-caret centres the caret's place and marks it", async () => {
  const t = setup({ port: { jumpFromCursor: async () => [{ page: 0, x: 72, y: 144 }] } })
  t.bridge.state.caret = { path: [1], text: "Body" }
  await t.jumps.showCaret(true)
  // 600pt wide page over 595 -> scale ~1.0084; y 144 -> 24 + 145.2, minus a third of the (unset) viewport.
  expect(t.scrolls.length).toBe(1)
  expect(t.session.marker.value?.page).toBe(0)
  await sleep(30)
  expect(t.session.marker.value?.shown).toBe(true)
})

test("show-caret on a caret that is not in the preview says so", async () => {
  const t = setup({ port: { jumpFromCursor: async () => [] } })
  await t.jumps.showCaret(true)
  expect(t.session.note.value).toBe("The caret's text isn't in the preview.")
})

test("show-caret from the editor-only mode shows the preview first", async () => {
  const t = setup({ mode: "edit", port: { jumpFromCursor: async () => [{ page: 0, x: 0, y: 0 }] } })
  await t.jumps.showCaret(true)
  expect(t.mode()).toBe("split")
})

test("the caret moving while both sides show scrolls the preview to it only when it is out of view", async () => {
  const t = setup({ port: { jumpFromCursor: async () => [{ page: 0, x: 0, y: 5000 }] } })
  t.session.viewport.value = 400
  t.jumps.attach()
  t.bridge.caretMoved()
  await sleep(FOLLOW_DELAY + 60)
  expect(t.scrolls.length).toBe(1)
  expect(t.session.marker.value).toBe(null)
  t.jumps.detach()
})

test("the editor's scroll lines the preview up with the block at its top, once it rests", async () => {
  const t = setup({ port: { jumpFromCursor: async () => [{ page: 0, x: 0, y: 200 }] } })
  t.bridge.state.scroll = { offset: 300, viewport: 400, content: 2000 }
  t.bridge.state.places = [
    { path: [0], text: "Title", top: 0, height: 40 },
    { path: [1], text: "Body text", top: 320, height: 60 },
  ]
  t.jumps.attach()
  t.bridge.scrolled()
  t.bridge.scrolled()
  expect(t.scrolls).toEqual([])
  await sleep(SCROLL_IDLE + 80)
  expect(t.scrolls.length).toBe(1)
  expect(t.scrolls[0]).toBeGreaterThan(0)
  t.jumps.detach()
})

test("the editor at its top takes the preview to its top", async () => {
  const t = setup()
  t.bridge.state.scroll = { offset: 0, viewport: 400, content: 2000 }
  await t.jumps.followTop()
  expect(t.scrolls).toEqual([0])
})

test("with Follow off, or one side showing, the editor's scroll moves nothing", async () => {
  const off = setup({ follow: false })
  off.jumps.attach()
  off.bridge.scrolled()
  await sleep(SCROLL_IDLE + 40)
  expect(off.scrolls).toEqual([])

  const edit = setup({ mode: "edit" })
  edit.bridge.state.scroll = { offset: 300, viewport: 400, content: 2000 }
  await edit.jumps.followTop()
  expect(edit.scrolls).toEqual([])
})

test("a reveal's own scrolling of the editor isn't followed for a moment", async () => {
  const t = setup({ port: { jumpFromCursor: async () => [{ page: 0, x: 0, y: 200 }] } })
  t.bridge.state.scroll = { offset: 0, viewport: 400, content: 2000 }
  await t.jumps.reveal([1])
  await t.jumps.followTop()
  expect(t.scrolls).toEqual([])
  expect(QUIET).toBeGreaterThan(0)
})

test("the first error with a block is selected, else its message is said", async () => {
  const t = setup({
    port: {
      async compile() {
        return {
          ok: false,
          pages: [],
          problems: [{ error: true, message: "unknown variable", file: DOC_FILE, start: 10, end: 12 }],
          blocked: [],
        }
      },
    },
  })
  t.session.compile.request(SOURCE, 600)
  await sleep(40)
  await t.jumps.revealFirstError()
  expect(t.bridge.log).toEqual(["reveal 1"])

  const noBlock = setup({
    port: {
      async compile() {
        return { ok: false, pages: [], problems: [{ error: true, message: "boom", file: "/x.typ", start: 1, end: 2 }], blocked: [] }
      },
    },
  })
  noBlock.session.compile.request(SOURCE, 600)
  await sleep(40)
  await noBlock.jumps.revealFirstError()
  expect(noBlock.bridge.log).toEqual([])
  expect(noBlock.session.note.value).toBe("boom")
})

test("while the source shows, a click puts its caret there instead of revealing a block", async () => {
  const taken: string[] = []
  const shown = setup({
    mode: "preview",
    source: (file, offset) => (taken.push(`${file} ${offset}`), true),
    port: { jumpFromClick: async () => ({ type: "file", file: DOC_FILE, offset: 12 }) },
  })
  await shown.jumps.click(0, 1, 1)
  expect(taken).toEqual([`${DOC_FILE} 12`])
  expect(shown.bridge.log).toEqual([])
  expect(shown.mode()).toBe("split")

  // Source mode closed: the block editor gets the jump.
  const closed = setup({ source: () => false, port: { jumpFromClick: async () => ({ type: "file", file: DOC_FILE, offset: 12 }) } })
  await closed.jumps.click(0, 1, 1)
  expect(closed.bridge.log).toEqual(["reveal 1 \"Body\""])
})
