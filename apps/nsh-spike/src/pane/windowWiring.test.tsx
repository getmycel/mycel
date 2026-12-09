// The window's wiring of the panes and their rails (`Workspace.vue`), in the whole app with the workspace's
// page store stood in (`fixture/fakeWorkspace.ts`: the headless runner has no data folder).
import { expect, open, test } from "nsh/test"
import { fakeWorkspace } from "./fixture/fakeWorkspace"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const

const pages = () => [
  { id: "p1", title: "Notes", source: "= Notes\n\nFirst page text." },
  { id: "p2", title: "Draft", source: "= Draft\n\nSecond page text." },
]

test("a narrow window's pane switch names the pages the two panes show", async () => {
  const workspace = fakeWorkspace(pages())
  const app = await open("./fixture/NarrowWindowApp.tsx", { platform: "linux", width: 760, height: 820, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("First page text.")
  // Ctrl-click opens the other page to the side: two panes in a window too narrow for both.
  await app.keyboard.down("mod")
  await app.press("id:page:Draft")
  await app.keyboard.up("mod")
  await app.waitFor("id:pane-switch")
  // The switch is labelled with the titles, not with its fallbacks.
  expect(app.shows("First page")).toBe(false)
  expect(app.shows("Second page")).toBe(false)
  const named = (title: string) => app.texts().filter((t) => t === title).length
  expect(named("Notes")).toBeGreaterThan(1)
  expect(named("Draft")).toBeGreaterThan(1)
})

const withFiles = () => [{ id: "p1", title: "Notes", source: "= Notes\n\nFirst page text.", files: { "refs.bib": "@book{a, title={A}}" } }]

test("the rail adds files to the page it shows and lists them, and deleting one lists the rest", async () => {
  const workspace = fakeWorkspace(withFiles())
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("id:file:refs.bib")

  app.onPick(() => [{ name: "extra.bib", data: new Uint8Array([1, 2]) }])
  await app.press("id:add-files")
  await app.waitFor("Added extra.bib")
  // Written to the open page, then listed again by the window (the rail's `changed`).
  expect(workspace.calls).toEqual(["write p1 extra.bib"])
  await app.waitFor("id:file:extra.bib")

  await app.press("id:delete:refs.bib")
  await app.press("Delete")
  await app.waitFor("Deleted refs.bib")
  expect(workspace.calls).toEqual(["write p1 extra.bib", "remove p1 refs.bib"])
  await app.waitUntil(() => !app.shows("id:file:refs.bib"))
  expect(app.shows("id:file:extra.bib")).toBe(true)
})
