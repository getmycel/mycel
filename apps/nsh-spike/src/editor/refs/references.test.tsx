// The `@` menu, the reference chip and the Add a source dialog in the editor window.
import { expect, open, test } from "nsh/test"

const DESKTOP = { platform: "linux", width: 1024, height: 760 } as const

test("@key shows what it points at, and @ offers the labels and Add a source…", async () => {
  const app = await open("./fixture/RefsApp.tsx", DESKTOP)
  await app.waitFor("id:source")
  // The chip says the section's title; the document keeps `@intro`.
  await app.waitFor("id:reference")
  expect(app.shows("Introduction")).toBe(true)
  await app.keyboard.press("mod+end")
  await app.type("id:editor", " @")
  await app.waitFor("id:slash-menu")
  await app.waitFor("id:option:ref:intro")
  await app.waitFor("id:option:ref::add-source")
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("id:slash-menu"))
})

test("a click on a reference chip opens its source", async () => {
  const app = await open("./fixture/RefsApp.tsx", DESKTOP)
  await app.waitFor("id:reference")
  await app.press("id:reference")
  await app.waitFor("label:Typst source")
  expect(app.shows("id:reference")).toBe(false)
})

test("Add a source… opens the dialog; when the .bib file can't be written the dialog says why and keeps its form", async () => {
  const app = await open("./fixture/RefsApp.tsx", DESKTOP)
  await app.waitFor("id:source")
  await app.keyboard.press("mod+end")
  await app.type("id:editor", " @")
  await app.waitFor("id:option:ref::add-source")
  await app.press("id:option:ref::add-source")
  await app.waitFor("id:source-dialog")
  await app.type("id:source-title", "Moss and its friends")
  await app.press("id:source-add")
  await app.waitFor("id:source-error")
  expect(app.shows("id:source-dialog")).toBe(true)
  await app.press("id:source-cancel")
  await app.waitUntil(() => !app.shows("id:source-dialog"))
})
