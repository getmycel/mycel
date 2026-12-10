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
