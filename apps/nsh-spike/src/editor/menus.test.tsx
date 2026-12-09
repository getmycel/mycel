// The editor's menus in a window (`fixture/EditorApp.tsx`): the block menu
// under the caret, the format and link bubbles, the context menu and the
// block handle's menu, each driven as a person would.
import { expect, open, test, type App } from "nsh/test"

const DESKTOP = { platform: "linux", width: 1024, height: 760 } as const
const source = (app: App) => (app.texts().find((t) => t.startsWith("source:\n")) ?? "").slice("source:\n".length)

/** The fixture ("= Notes", "Hello") with the caret at the end of its document. */
async function atEnd(): Promise<App> {
  const app = await open("./fixture/EditorApp.tsx", DESKTOP)
  await app.waitFor("id:source")
  await app.press("Hello")
  await app.keyboard.press("mod+end")
  return app
}

test("/ opens the block menu; arrows and Enter insert the block", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\n/head")
  await app.waitFor("id:slash-menu")
  expect(app.shows("id:option:h3")).toBe(true)
  expect(app.shows("id:option:bullet")).toBe(false)
  await app.keyboard.press("arrowdown")
  await app.keyboard.press("enter")
  await app.waitUntil(() => !app.shows("id:slash-menu"))
  await app.type("id:editor", "Sub")
  await app.waitUntil(() => source(app).includes("== Sub"))
})

test("Escape keeps the text; a press on a block menu item inserts it", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\n/quo")
  await app.waitFor("id:slash-menu")
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("id:slash-menu"))
  await app.type("id:editor", "te")
  expect(app.shows("id:slash-menu")).toBe(false)
  await app.waitUntil(() => source(app).includes("quote"))
  await app.type("id:editor", "\n/tab")
  await app.press("id:option:table")
  await app.waitUntil(() => source(app).includes("#table(\n  columns: 3,"))
})

test("# opens the menu for a function name; ( closes it", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\n#")
  await app.waitFor("id:slash-menu")
  await app.type("id:editor", "line(")
  await app.waitUntil(() => !app.shows("id:slash-menu"))
})

test("the format bubble toggles marks on the selection and shows them pressed", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\nword")
  await app.keyboard.press("shift+home")
  await app.waitFor("id:format-bubble")
  await app.press("id:format:bold")
  await app.waitUntil(() => source(app).includes("*word*"))
  await app.press("id:format:highlight")
  await app.waitUntil(() => source(app).includes("#highlight["))
})

test("Mod-K edits the selection's link; the link bubble removes it", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\nsite")
  await app.keyboard.press("shift+home")
  await app.keyboard.press("mod+k")
  await app.waitFor("id:link:address")
  await app.type("id:link:address", "example.com")
  await app.press("id:link:save")
  await app.waitUntil(() => source(app).includes('#link("https://example.com")[site]'))
  // Into the link: Save leaves the caret at its end, which is outside it (links are not inclusive).
  await app.keyboard.press("arrowleft")
  await app.keyboard.press("arrowleft")
  await app.waitFor("id:link:remove")
  await app.press("id:link:remove")
  await app.waitUntil(() => !source(app).includes("#link("))
})

test("the context menu duplicates and deletes the block under the pointer", async () => {
  const app = await atEnd()
  await app.rightClick("Hello")
  expect(app.menu()).not.toBe(null)
  await app.chooseMenuItem("Duplicate block")
  await app.waitUntil(() => source(app).includes("Hello\n\nHello"))
  await app.rightClick("Notes")
  await app.chooseMenuItem("Delete block")
  await app.waitUntil(() => !source(app).includes("= Notes"))
})

test("the block handle's menu turns the caret's block into a heading", async () => {
  const app = await atEnd()
  await app.press("id:block-handle")
  await app.press("Turn into…")
  await app.press("Heading 2")
  await app.waitUntil(() => source(app).includes("== Hello"))
})

test("Table… → Insert column right adds a column and keeps columns in step", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\n/table")
  await app.keyboard.press("enter")
  await app.waitUntil(() => source(app).includes("columns: 3,"))
  await app.type("id:editor", "a")
  await app.rightClick("a >> nth=0")
  await app.chooseMenuItem("Table… > Insert column right")
  await app.waitUntil(() => source(app).includes("columns: 4,"))
  expect(source(app)).toContain("table.header([a], [], [], [])")
})
