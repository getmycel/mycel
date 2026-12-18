// The window's wiring of the panes and their rails (`Workspace.vue`), in the whole app with the workspace's
// page store stood in (`fixture/fakeWorkspace.ts`: the headless runner has no data folder).
import { expect, open, test } from "nsh/test"
import { fakeWorkspace } from "./fixture/fakeWorkspace"
import { PANES_KEY } from "./panes"

// Wide enough that the editor side is clearly over the rail's 520pt fold line (1280 left it at
// 519.5pt with the sidebar and the split handle: nsh 0.9 rounds that down, 0.8 rounded it up).
const DESKTOP = { platform: "linux", width: 1400, height: 820 } as const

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

// Bytes can't cross from the test's page store to the app (a Uint8Array arrives as a plain object), so the
// .zip of a page with files is tested on its own (`dialogs/exports.test.tsx`); here the window's hook is
// asked about a page with none, and the export stays a plain .typ.
test("exporting a page without files as Typst source writes the .typ as it is", async () => {
  const workspace = fakeWorkspace([{ id: "p1", title: "Notes", source: "= Notes\n\nFirst page text." }])
  const saved: { name: string; bytes: string }[] = []
  const saveBytes = async (name: string, data: Uint8Array) => {
    saved.push({ name, bytes: Array.from({ length: Object.keys(data as object).length }, (_, i) => String.fromCharCode((data as unknown as number[])[i]!)).join("") })
    return "/tmp/saved"
  }
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": { ...workspace.members, "Files.saveBytes": saveBytes } } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("First page text.")
  await app.keyboard.press("mod+p")
  await app.type("label:Find a command or page", "export .typ")
  await app.keyboard.press("enter")
  await app.waitFor("Exported Typst source")
  expect(saved).toEqual([{ name: "Notes.typ", bytes: "= Notes\n\nFirst page text." }])
})

test("Files… on a page with none opens the system's file picker, as main does, and adds what is picked", async () => {
  const workspace = fakeWorkspace([{ id: "p1", title: "Notes", source: "= Notes\n\nFirst page text." }])
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("First page text.")
  // One heading and no files: nothing to show in a rail.
  expect(app.shows("id:rail")).toBe(false)

  // Cancelling the picker changes nothing: no rail, nothing written, nothing said.
  let picks = 0
  app.onPick(() => {
    picks++
    return []
  })
  await app.keyboard.press("mod+p")
  await app.type("label:Find a command or page", "files")
  await app.keyboard.press("enter")
  await app.waitUntil(() => picks === 1)
  expect(workspace.calls).toEqual([])
  expect(app.shows("id:add-files")).toBe(false)

  app.onPick(() => [{ name: "extra.bib", data: new Uint8Array([1]) }])
  await app.keyboard.press("mod+p")
  await app.type("label:Find a command or page", "files")
  await app.keyboard.press("enter")
  await app.waitFor("Added extra.bib")
  expect(workspace.calls).toEqual(["write p1 extra.bib"])
  // The page has a file now, so its rail lists it.
  await app.waitFor("id:file:extra.bib")
})

test("Files… on a page with files unfolds a folded rail on Files; a page without any has no rail", async () => {
  const workspace = fakeWorkspace([
    { id: "p1", title: "Notes", source: "= Notes\n\nFirst page text.", files: { "refs.bib": "@book{a}" } },
    { id: "p2", title: "Draft", source: "= Draft\n\nSecond page text." },
  ])
  const app = await open("../../App.tsx", { ...DESKTOP, storage: { "mycel:files-rail": "1", "mycel:rail-tab": "contents" }, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("id:rail-open:files")
  expect(app.shows("id:add-files")).toBe(false)

  await app.keyboard.press("mod+p")
  await app.type("label:Find a command or page", "files")
  await app.keyboard.press("enter")
  await app.waitFor("id:add-files")
  expect(app.shows("id:file:refs.bib")).toBe(true)

  // Draft has no files: it has no rail.
  await app.press("id:page:Draft")
  await app.waitFor("Second page text.")
  await app.waitUntil(() => !app.shows("id:add-files"))
})

test("the Page menu lists Template Options…, Files…, Open to the Side, Star or Unstar and Delete Page… for a page, and Files… runs from it", async () => {
  const workspace = fakeWorkspace([{ id: "p1", title: "Notes", source: "= Notes\n\nFirst page text." }])
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("First page text.")
  await app.press("Page")
  for (const label of ["Template Options…", "Files…", "Open to the Side", "Star or Unstar", "Delete Page…"]) await app.waitFor(label)
  app.onPick(() => [{ name: "extra.bib", data: new Uint8Array([1]) }])
  await app.press("Files…")
  await app.waitFor("Added extra.bib")
  expect(workspace.calls).toEqual(["write p1 extra.bib"])
})

test("Template Options… in the Page menu opens the options of the page's template once the editor gives its source", async () => {
  const workspace = fakeWorkspace([{ id: "p1", title: "Notes", source: "= Notes\n\nFirst page text." }])
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("First page text.")
  await app.press("Page")
  await app.press("Template Options…")
  await app.waitFor("id:options-cancel")
  await app.waitFor("Template options")
})

/** Whether pane `key` shows its bar (two panes are open). */
const bar = (app: Awaited<ReturnType<typeof open>>, key: string) => app.shows(`id:pane-title:${key}`)

test("Ctrl-click on a row and the row menu each open a page in a second pane", async () => {
  const workspace = fakeWorkspace(pages())
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("First page text.")
  expect(bar(app, "b")).toBe(false)

  // Ctrl-click: another page, in a pane of its own.
  await app.keyboard.down("mod")
  await app.press("id:page:Draft")
  await app.keyboard.up("mod")
  await app.waitFor("id:pane-title:b")
  await app.waitFor("Second page text.")
  expect(app.shows("First page text.")).toBe(true)

  // Closing the second pane leaves the first; the row menu opens the page to the side again.
  await app.press("id:pane-close:b")
  await app.waitUntil(() => !bar(app, "b"))
  await app.press("id:page-actions:Draft")
  await app.press("Open to the side")
  await app.waitFor("id:pane-title:b")
  await app.waitFor("Second page text.")
})

test("the Page menu opens the shown page to the side: the same page in both panes", async () => {
  const workspace = fakeWorkspace(pages())
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("First page text.")
  await app.press("Page")
  await app.press("Open to the Side")
  await app.waitFor("id:pane-title:b")
  await app.waitUntil(() => app.texts().filter((t) => t === "First page text.").length > 1)
})

test("the header names the page the window shows, with its star, instead of the document's title", async () => {
  const workspace = fakeWorkspace(pages())
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("First page text.")
  await app.waitUntil(() => app.accessibility("id:title")?.name === "Notes")
  expect(app.shows("id:star")).toBe(true)
  await app.press("id:page:Draft")
  await app.waitUntil(() => app.accessibility("id:title")?.name === "Draft")
})

test("both panes on one page: typing in either pane shows in both", async () => {
  const workspace = fakeWorkspace(pages())
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("First page text.")
  await app.keyboard.press("mod+\\")
  await app.waitFor("id:pane-title:b")
  const both = (text: string) => app.count(`id:editor >> text:${text}`) === 2
  await app.waitUntil(() => both("First page text."))

  await app.press("id:pane:b:editor >> text:First page text.")
  await app.keyboard.press("end")
  await app.type("id:pane:b:editor >> id:editor", " right")
  await app.waitUntil(() => both("First page text. right"))

  await app.press("id:pane:a:editor >> text:First page text. right")
  await app.keyboard.press("end")
  await app.type("id:pane:a:editor >> id:editor", " left")
  await app.waitUntil(() => both("First page text. right left"))
})

test("a workspace with pages opens on No page open, not the welcome document, and with nothing to save", async () => {
  const workspace = fakeWorkspace(pages())
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:no-page")
  expect(app.shows("Welcome to Mycel")).toBe(false)
  expect(app.enabled("id:save")).toBe(false)
  // A page pressed in the sidebar takes its place.
  await app.press("id:page:Draft")
  await app.waitFor("Second page text.")
  expect(app.shows("id:no-page")).toBe(false)
})

// (Headless, the stood-in page list answers at once: whether the window stays blank until it has, instead of
// showing the welcome document for a moment, only shows with a real data folder.)
test("the page the last launch left open opens again, in place of No page open", async () => {
  const workspace = fakeWorkspace(pages())
  const app = await open("../../App.tsx", { ...DESKTOP, storage: { [PANES_KEY]: JSON.stringify({ a: "p2", b: null }) }, modules: { "mycel-native": workspace.members } })
  await app.waitFor("Second page text.")
  expect(app.shows("id:no-page")).toBe(false)
  expect(app.shows("Welcome to Mycel")).toBe(false)
})
