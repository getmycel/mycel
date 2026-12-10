// An open file's page whose file changed on disk (`linked.ts`, shown by
// `FileNotice`): the notice comes when the page shows and when the watcher
// fires, and both ways out do what they say.
import { expect, open, test } from "nsh/test"

const DESKTOP = { platform: "linux", width: 900, height: 600 } as const

test("a file changed under a page's edits offers Load theirs, which loads it and opens the page again", async () => {
  const app = await open("./fixture/LinkedNoticeApp.tsx", DESKTOP)
  await app.waitFor("notes.typ was changed by another program.")
  await app.press("Load theirs")
  await app.waitFor("reloaded p1")
  await app.waitFor("opened p1")
  await app.waitFor("Loaded notes.typ from disk")
  // Pending edits were written before loading, never after.
  expect(app.shows("flushed")).toBe(true)
  expect(app.shows("notes.typ was changed by another program.")).toBe(false)
})

test("Keep mine writes the page over the file, and the watcher brings the notice back", async () => {
  const app = await open("./fixture/LinkedNoticeApp.tsx", DESKTOP)
  await app.waitFor("notes.typ was changed by another program.")
  await app.press("Keep mine")
  await app.waitFor("wrote = Mine over the file")
  // Its other file changed on disk too: asked about, then written over.
  await app.waitFor("refs.bib changed on disk")
  await app.waitFor("asked about refs.bib")
  await app.waitFor("wrote refs.bib over its change")
  await app.waitFor("Saved notes.typ")
  expect(app.shows("notes.typ was changed by another program.")).toBe(false)
  await app.press("Change it outside")
  await app.waitFor("notes.typ was changed by another program.")
})
