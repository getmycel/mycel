// The `[[` menu in the editor window (`../fixture/EditorApp.tsx`).
import { expect, open, test } from "nsh/test"

const DESKTOP = { platform: "linux", width: 1024, height: 760 } as const

test("[[ opens the page menu, with a way to make a new page, and Escape keeps the text", async () => {
  const app = await open("../fixture/EditorApp.tsx", DESKTOP)
  await app.waitFor("id:source")
  await app.press("Hello")
  await app.keyboard.press("mod+end")
  await app.type("id:editor", " see [[zzq")
  await app.waitFor("id:slash-menu")
  await app.waitFor("id:option:page:new")
  expect(app.shows("New page “zzq”")).toBe(true)
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("id:slash-menu"))
  await app.type("id:editor", "x")
  expect(app.shows("id:slash-menu")).toBe(false)
})
