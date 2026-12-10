// The page's files shown in the pane (`PaneFileView.vue`): a chapter in a block editor of its own, a text file as
// text (a .bib with its entries), an asset with its size and Download. In the whole window with the page store
// stood in (`fixture/fakeWorkspace.ts`: the headless runner has no data folder).
import { expect, open, test } from "nsh/test"
import { fakeWorkspace } from "./fixture/fakeWorkspace"

// Wide enough that the editor side is clearly over the rail's 520pt fold line (1280 left it at
// 519.5pt with the sidebar and the split handle: nsh 0.9 rounds that down, 0.8 rounded it up).
const DESKTOP = { platform: "linux", width: 1400, height: 820 } as const

const BIB = "@book{knuth, author = {Donald Knuth}, title = {The Art of Computer Programming}, year = {1968}}\n"

async function openNotes(files: Record<string, string>, source = "= Notes\n\nFirst page text.") {
  const workspace = fakeWorkspace([{ id: "p1", title: "Notes", source, files }])
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.waitFor("First page text.")
  return { app, workspace }
}

test("a .bib shows as text with its entries beside it; typing is saved and the entries follow, in the rail too", async () => {
  const { app, workspace } = await openNotes({ "refs.bib": BIB })
  // The rail's row counts the entries.
  await app.waitFor("id:file:refs.bib >> text:1 entry")
  await app.press("id:file:refs.bib")
  await app.waitFor("id:source-file-text")
  expect(app.value("id:source-file-text")).toBe(BIB)
  await app.waitFor("id:bib-entry:knuth")
  // The count is a header, drawn in capitals.
  expect(app.shows("1 ENTRY")).toBe(true)
  expect(app.shows("Knuth, 1968")).toBe(true)
  expect(app.shows("The Art of Computer Programming")).toBe(true)
  // The main document's editor is hidden, not gone, and takes no source mode meanwhile.
  expect(app.shows("First page text.")).toBe(false)
  await app.waitUntil(() => !app.enabled("id:source-switch:a:typst"))

  await app.type("id:source-file-text", "@misc{web, title = {A page}, year = {2020}}\n")
  await app.waitFor("2 ENTRIES")
  await app.waitFor("id:bib-entry:web")
  // Saved after the pause in typing, once, as the one stretch that changed.
  await app.waitUntil(() => workspace.calls.includes("edit p1 refs.bib"))
  await app.wait(500)
  expect(workspace.calls).toEqual(["edit p1 refs.bib"])
  // The preview compiled the page again with it, and the rail read the new count.
  await app.waitFor("id:file:refs.bib >> text:2 entries")

  // Back to the document: the editor is there as it was, and source mode is offered again.
  await app.press("id:file:main.typ")
  await app.waitFor("First page text.")
  expect(app.shows("id:source-file")).toBe(false)
  await app.waitUntil(() => app.enabled("id:source-switch:a:typst"))
})

test("an empty .bib says it has no entries yet", async () => {
  const { app } = await openNotes({ "refs.bib": "% nothing here\n" })
  await app.press("id:file:refs.bib")
  await app.waitFor("No entries yet.")
  expect(app.shows("0 ENTRIES")).toBe(true)
})

test("a data file shows as text without an entry list", async () => {
  const { app } = await openNotes({ "data.csv": "a,b\n1,2\n" })
  await app.press("id:file:data.csv")
  await app.waitFor("id:source-file-text")
  expect(app.value("id:source-file-text")).toBe("a,b\n1,2\n")
  expect(app.shows("id:bib-entries")).toBe(false)
})

test("a chapter the document includes opens in a block editor under its bar, and Back to main.typ returns", async () => {
  const { app, workspace } = await openNotes(
    { "chapter.typ": "= Chapter One\n\nChapter text.", "other.typ": "Not included." },
    '= Notes\n\nFirst page text.\n\n#include "chapter.typ"',
  )
  await app.press("id:file:chapter.typ")
  await app.waitFor("id:chapter-bar")
  expect(app.shows("Chapter ·")).toBe(true)
  await app.waitFor("Chapter text.")
  expect(app.shows("First page text.")).toBe(false)
  // Opening it writes nothing.
  await app.wait(500)
  expect(workspace.calls).toEqual([])

  await app.press("Back to main.typ")
  await app.waitFor("First page text.")
  expect(app.shows("id:chapter-bar")).toBe(false)
  expect(app.shows("Chapter text.")).toBe(false)

  // A .typ nothing includes is a text file.
  await app.press("id:file:other.typ")
  await app.waitFor("id:source-file-text")
  expect(app.shows("id:chapter-bar")).toBe(false)
})

test("typing in a chapter saves it as Typst", async () => {
  const { app, workspace } = await openNotes({ "chapter.typ": "= Chapter One\n\nChapter text." }, '= Notes\n\nFirst page text.\n\n#include "chapter.typ"')
  await app.press("id:file:chapter.typ")
  await app.waitFor("Chapter text.")
  await app.press("Chapter text.")
  await app.keyboard.press("end")
  await app.type("id:chapter-file >> id:editor", " More.")
  await app.waitFor("Chapter text. More.")
  // A chapter kept as text is edited in place (one kept as blocks is refused by Rust and written whole).
  await app.waitUntil(() => workspace.calls.includes("edit p1 chapter.typ"))
  const written = new TextDecoder().decode(Uint8Array.from(Object.values(workspace.pages[0]!.files.get("chapter.typ")!)))
  expect(written).toContain("Chapter text. More.")
})

test("an asset shows its size and Download, and says when there is no preview", async () => {
  const { app } = await openNotes({ "archive.zip": "PK-not-really-a-zip" })
  await app.press("id:file:archive.zip")
  await app.waitFor("id:asset-file")
  await app.waitFor("No preview for this kind of file.")
  expect(app.shows("19 B")).toBe(true)
  expect(app.enabled("id:asset-download")).toBe(true)
  expect(app.shows("id:asset-preview")).toBe(false)
})

test("an image asset shows as a picture", async () => {
  const { app } = await openNotes({ "logo.png": "stand-in bytes" })
  await app.press("id:file:logo.png")
  await app.waitFor("id:asset-preview")
  expect(app.shows("No preview for this kind of file.")).toBe(false)
})

test("another page in the pane shows its main document, not the file the last one showed", async () => {
  const workspace = fakeWorkspace([
    { id: "p1", title: "Notes", source: "= Notes\n\nFirst page text.", files: { "refs.bib": BIB } },
    { id: "p2", title: "Draft", source: "= Draft\n\nSecond page text." },
  ])
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": workspace.members } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.press("id:file:refs.bib")
  await app.waitFor("id:source-file-text")
  await app.press("id:page:Draft")
  await app.waitFor("Second page text.")
  expect(app.shows("id:source-file")).toBe(false)
  await app.press("id:page:Notes")
  await app.waitFor("First page text.")
  expect(app.shows("id:source-file")).toBe(false)
})

test("a .bib changed elsewhere while it is open keeps that change when the view saves, and the view shows it", async () => {
  const { app, workspace } = await openNotes({ "refs.bib": BIB })
  await app.press("id:file:refs.bib")
  await app.waitFor("id:source-file-text")
  // Another pane's Add source appends to the file meanwhile.
  const other = "\n@misc{other, title = {Other}, year = {2001}}\n"
  workspace.pages[0]!.files.set("refs.bib", new TextEncoder().encode(BIB + other))

  await app.type("id:source-file-text", "@misc{web, title = {A page}, year = {2020}}\n")
  await app.waitUntil(() => workspace.calls.includes("edit p1 refs.bib"))
  const stored = () => new TextDecoder().decode(Uint8Array.from(Object.values(workspace.pages[0]!.files.get("refs.bib")!)))
  expect(stored()).toBe(`@misc{web, title = {A page}, year = {2020}}\n${BIB}${other}`)
  await app.waitUntil(() => (app.value("id:source-file-text") ?? "").includes("@misc{other"))
  expect(app.value("id:source-file-text")).toBe(stored())
  await app.waitFor("id:bib-entry:other")
})

test("a change made elsewhere where the view types moves the view's stretch after it, in the file and in the view", async () => {
  const { app, workspace } = await openNotes({ "refs.bib": BIB })
  await app.press("id:file:refs.bib")
  await app.waitFor("id:source-file-text")
  // Something lands at the start of the file meanwhile, where the view types; the view still has the old text.
  const before = "% added elsewhere\n"
  workspace.pages[0]!.files.set("refs.bib", new TextEncoder().encode(before + BIB))

  await app.type("id:source-file-text", "@misc{web, title = {A page}, year = {2020}}\n")
  await app.waitUntil(() => workspace.calls.includes("edit p1 refs.bib"))
  const stored = new TextDecoder().decode(Uint8Array.from(Object.values(workspace.pages[0]!.files.get("refs.bib")!)))
  // Sent at the view's offsets, the edit would have gone before the other change.
  expect(stored).toBe(`${before}@misc{web, title = {A page}, year = {2020}}\n${BIB}`)
  await app.waitUntil(() => (app.value("id:source-file-text") ?? "").includes("% added elsewhere"))
  expect(app.value("id:source-file-text")).toBe(stored)
})

test("a text file Rust refuses to edit in place is written whole", async () => {
  const workspace = fakeWorkspace([{ id: "p1", title: "Notes", source: "= Notes\n\nFirst page text.", files: { "refs.bib": BIB } }])
  const refused = async () => {
    workspace.calls.push("edit refused")
    throw new Error("refs.bib isn't a text file of the page")
  }
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": { ...workspace.members, "Pages.editFile": refused } } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.press("id:file:refs.bib")
  await app.waitFor("id:source-file-text")
  await app.type("id:source-file-text", "@misc{web, title = {A page}, year = {2020}}\n")
  await app.waitUntil(() => workspace.calls.includes("write p1 refs.bib"))
  expect(workspace.calls).toEqual(["edit refused", "write p1 refs.bib"])
  expect(app.shows("Couldn't save refs.bib")).toBe(false)
})

test("keys don't reach the hidden document while a file shows", async () => {
  const { app } = await openNotes({ "archive.zip": "PK", "chapter.typ": "Chapter text." }, '= Notes\n\nFirst page text.\n\n#include "chapter.typ"')
  // The document had the keys; then a file is shown from the rail.
  await app.press("First page text.")
  await app.press("id:file:archive.zip")
  await app.waitFor("id:asset-file")
  await app.keyboard.press("x")
  await app.keyboard.press("enter")
  await app.press("id:file:chapter.typ")
  await app.waitFor("Chapter text.")
  await app.keyboard.press("y")
  await app.press("id:file:main.typ")
  await app.waitFor("First page text.")
  expect(app.texts().filter((t) => t.includes("page text"))).toEqual(["First page text."])
})

test("Download saves the asset where the user picks and says where", async () => {
  const workspace = fakeWorkspace([{ id: "p1", title: "Notes", source: "= Notes\n\nFirst page text.", files: { "archive.zip": "PK-not-really-a-zip" } }])
  const saved: { name: string; size: number }[] = []
  const saveBytes = async (name: string, data: Uint8Array) => {
    saved.push({ name, size: Object.keys(data as object).length })
    return "/tmp/archive.zip"
  }
  const app = await open("../../App.tsx", { ...DESKTOP, modules: { "mycel-native": { ...workspace.members, "Files.saveBytes": saveBytes } } })
  await app.waitFor("id:page:Notes")
  await app.press("id:page:Notes")
  await app.press("id:file:archive.zip")
  await app.waitFor("id:asset-file")
  await app.press("id:asset-download")
  await app.waitFor("Saved /tmp/archive.zip")
  expect(saved).toEqual([{ name: "archive.zip", size: 19 }])
})
