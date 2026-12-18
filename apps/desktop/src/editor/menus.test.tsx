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

test("a long block menu scrolls inside its popup and keeps the highlighted row in sight", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\n/")
  await app.waitFor("id:slash-menu")
  // The plugins' blocks join the list a moment after it opens; press keys only on the whole list.
  await app.waitUntil(() => app.texts().includes("plugin"))
  /** Row `key` is highlighted and drawn wholly inside the menu. */
  const shown = (key: string) => {
    const menu = app.layout("id:slash-menu")
    const row = app.layout(`id:option:${key}`)
    if (app.accessibility(`id:option:${key}`)?.selected !== true || !menu || !row) return false
    return row.y >= menu.y && row.y + row.height <= menu.y + menu.height
  }
  expect(shown("h1")).toBe(true)
  // ArrowUp wraps from the first row to the last one, below the first screen. The last is whatever
  // the menu ends with (the plugins' blocks come after the built-in ones), told by the row's label.
  const labels: string[] = []
  const walk = (node: { role?: string | null; label?: string | null; children?: readonly unknown[] | null }) => {
    if (node.role === "button" && node.label) labels.push(node.label)
    for (const child of node.children ?? []) walk(child as typeof node)
  }
  walk(app.accessibility("id:slash-menu") ?? {})
  const last = labels.at(-1) ?? ""
  expect(labels.length).toBeGreaterThan(10)
  await app.keyboard.press("arrowup")
  await app.waitUntil(
    () => {
      const menu = app.layout("id:slash-menu")
      const row = app.layout(`id:slash-menu >> role:button[${last}]`)
      if (app.accessibility(`id:slash-menu >> role:button[${last}]`)?.selected !== true || !menu || !row) return false
      return row.y >= menu.y && row.y + row.height <= menu.y + menu.height
    },
    { timeout: 2_000 },
  )
  await app.keyboard.press("arrowdown")
  await app.waitUntil(() => shown("h1"), { timeout: 2_000 })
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

test("Alt+F10 puts the keys on the format bubble: arrows walk it, Space presses, Escape gives them back", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\nword")
  await app.keyboard.press("shift+home")
  await app.waitFor("id:format-bubble")
  await app.keyboard.press("alt+f10")
  // On Bold: Space presses it, and the keys stay on the bubble.
  await app.keyboard.press("space")
  await app.waitUntil(() => source(app).includes("*word*"))
  // Right to Italic, Enter presses it.
  await app.keyboard.press("arrowright")
  await app.keyboard.press("enter")
  await app.waitUntil(() => /(\*_word_\*|_\*word\*_)/.test(source(app)))
  // Left wraps from Bold to the last button and back: Home is Bold again, which Space takes off.
  await app.keyboard.press("arrowleft")
  await app.keyboard.press("home")
  await app.keyboard.press("space")
  await app.waitUntil(() => !source(app).includes("*"))
  // Escape: the keys are the text's again, the selection kept.
  await app.keyboard.press("escape")
  await app.keyboard.press("end")
  await app.type("id:editor", "y")
  await app.waitUntil(() => /word\S*y/.test(source(app)))
})

test("Alt+F10 then Enter on the colour opens its menu", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\nword")
  await app.keyboard.press("shift+home")
  await app.waitFor("id:format-bubble")
  await app.keyboard.press("alt+f10")
  // End is Link; the colour is before it.
  await app.keyboard.press("end")
  await app.keyboard.press("arrowleft")
  await app.keyboard.press("enter")
  await app.waitFor("purple")
  await app.press("purple")
  await app.waitUntil(() => source(app).includes("#text(purple)[word]"))
})

test("after Alt+F10 a click in the text gives the keys back to it", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\nword")
  await app.keyboard.press("shift+home")
  await app.waitFor("id:format-bubble")
  await app.keyboard.press("alt+f10")
  await app.press("Hello")
  await app.waitUntil(() => !app.shows("id:format-bubble"))
  await app.keyboard.press("end")
  await app.keyboard.press("space")
  await app.type("id:editor", "there")
  await app.waitUntil(() => source(app).includes("Hello there"))
})

test("Alt+F10 at a link puts the keys on Open, Edit and Remove", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\nsite")
  await app.keyboard.press("shift+home")
  await app.keyboard.press("mod+k")
  await app.waitFor("id:link:address")
  await app.type("id:link:address", "example.com")
  await app.press("id:link:save")
  await app.waitUntil(() => source(app).includes('#link("https://example.com")[site]'))
  await app.keyboard.press("arrowleft")
  await app.keyboard.press("arrowleft")
  await app.waitFor("id:link:remove")
  await app.keyboard.press("alt+f10")
  await app.keyboard.press("end")
  await app.keyboard.press("enter")
  await app.waitUntil(() => !source(app).includes("#link("))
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
