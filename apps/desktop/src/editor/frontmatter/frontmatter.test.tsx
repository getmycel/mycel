// The front matter above the document, in the editor window.
import { expect, open, test } from "nsh/test"

/** The Typst the fixture shows under the editor. */
const source = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("source:")) ?? ""
const DESKTOP = { platform: "linux", width: 1024, height: 760 } as const

test("the template line and its arguments show above the document, and a field's edit writes the argument", async () => {
  const app = await open("./fixture/FrontApp.tsx", DESKTOP)
  await app.waitFor("id:front-matter")
  await app.waitFor("id:front-template-name")
  expect(app.shows("Template options")).toBe(true)
  expect(app.shows("charged-ieee 0.1.4")).toBe(true)
  expect(app.shows("id:front-field:title")).toBe(true)
  expect(app.shows("id:front-field:abstract")).toBe(true)
  expect(app.shows("id:front-field:date")).toBe(true)
  await app.type("label:Date", "x")
  await app.waitUntil(() => source(app).includes(`date: "2026x"`))
})

test("the setup lines open as code, and Template options opens the dialog", async () => {
  const app = await open("./fixture/FrontApp.tsx", DESKTOP)
  await app.waitFor("id:front-matter")
  expect(app.shows("id:front-setup")).toBe(false)
  await app.press("id:front-setup-toggle")
  await app.waitFor("id:front-setup")
  expect(app.shows("#set text(size: 9pt)")).toBe(true)
  await app.press("id:front-options")
})

test("the front matter sits above the text and scrolls away with it", async () => {
  const app = await open("./fixture/FrontApp.tsx", DESKTOP)
  await app.waitFor("id:front-matter")
  const header = app.layout("id:front-matter")!
  const intro = app.layout("id:editor >> text:Intro")!
  expect(header.y + header.height <= intro.y).toBe(true)
  // A document longer than the editor, so it scrolls.
  await app.press("id:editor >> text:Hello")
  await app.keyboard.press("mod+end")
  for (let i = 0; i < 40; i++) await app.keyboard.press("enter")
  await app.scroll("id:editor", -10_000)
  const top = app.layout("id:front-matter")!.y
  await app.scroll("id:editor", 200)
  await app.waitUntil(() => app.layout("id:front-matter")!.y < top - 100)
})

test("the document's metadata shows as fields of its own, and an edit writes #set document", async () => {
  const app = await open("./fixture/FrontApp.tsx", DESKTOP)
  await app.waitFor("id:front-matter")
  await app.waitFor("id:front-group:document")
  expect(app.shows("id:front-group:template")).toBe(true)
  expect(app.shows("id:front-document:title")).toBe(true)
  expect(app.shows("id:front-document:author")).toBe(true)
  await app.type("label:Author", "x")
  await app.waitUntil(() => source(app).includes(`#set document(title: [A paper], author: "T. Tungstenx")`))
  // The setup keeps its other line, and the metadata isn't in it.
  await app.press("id:front-setup-toggle")
  await app.waitFor("id:front-setup")
  expect(app.shows("#set text(size: 9pt)")).toBe(true)
})

test("an empty title block shows the document's title, and text typed into it becomes its own", async () => {
  const app = await open("./fixture/FrontApp.tsx", DESKTOP)
  await app.waitFor("id:document-title")
  expect(app.shows("id:document-title >> text:A paper")).toBe(true)
  await app.press("id:document-title")
  // Key by key: `type` would take the front matter's first field, the first input in the editor.
  for (const key of "mine") await app.keyboard.press(key)
  await app.waitUntil(() => source(app).includes("#title[mine]"))
  expect(app.shows("id:document-title")).toBe(false)
})
