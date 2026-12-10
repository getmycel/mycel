// The header's title for the page shown (`HeaderTitle.vue`), over a workspace in memory
// (`fixture/SidebarFixture.vue`, whose window "shows" the page the sidebar opens): the
// crumbs, the title, the star, and an open file's badge with its rename in place.
import { expect, open, test } from "nsh/test"
import { fileNameParts, fileNameProblem, folderOf } from "./fileName"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const

/** The accessible name of what `selector` names: its label, else the texts inside it. */
const textOf = (app: Awaited<ReturnType<typeof open>>, selector: string) => app.accessibility(selector)?.name ?? null

async function launch() {
  const app = await open("./fixture/SidebarApp.tsx", DESKTOP)
  await app.waitFor("id:page:Second")
  return app
}

test("a file's name splits at its last dot, and a name with a slash or none at all is refused", () => {
  expect(fileNameParts("thesis.typ")).toEqual({ stem: "thesis", extension: ".typ" })
  expect(fileNameParts("a.b.mycel")).toEqual({ stem: "a.b", extension: ".mycel" })
  expect(fileNameParts(".hidden")).toEqual({ stem: ".hidden", extension: "" })
  expect(fileNameProblem("")).toBe("The name can't be empty")
  expect(fileNameProblem("a/b")).toBe("The name can't contain / or \\")
  expect(fileNameProblem("..")).toBe("Not a file name")
  expect(fileNameProblem("notes")).toBe("")
  expect(folderOf("/home/me/docs/thesis.typ")).toBe("/home/me/docs")
  expect(folderOf("/thesis.typ")).toBe("/")
  expect(folderOf("thesis.typ")).toBe("")
})

test("the header shows the page's title, its folder as a crumb, and a page it is in as a crumb that opens it", async () => {
  const app = await launch()
  expect(app.shows("id:header-title")).toBe(false)
  await app.press("id:page:Notes:toggle")
  await app.press("id:page:Chapter 1")
  await app.waitFor("id:header-title")
  expect(textOf(app, "id:title")).toBe("Chapter 1")
  // A folder is a crumb to read, not to open.
  expect(textOf(app, "id:crumb:notes")).toBe("Notes")

  // A page inside Second: Second is a crumb that opens it.
  await app.press("id:page-actions:Second")
  await app.press("New page inside")
  await app.waitUntil(() => textOf(app, "id:title") === "Untitled")
  await app.waitFor("id:crumb:second")
  await app.press("id:crumb:second")
  await app.waitFor("text:opened: second")
  await app.waitUntil(() => textOf(app, "id:title") === "Second")
  expect(app.shows("id:crumb:second")).toBe(false)
})

test("the star beside the title stars and unstars the page shown", async () => {
  const app = await launch()
  await app.press("id:page:Second")
  await app.waitFor("id:star")
  expect(app.accessibility("id:star")?.label).toBe("Add to starred")
  await app.press("id:star")
  await app.waitFor("id:starred:Second")
  await app.waitUntil(() => app.accessibility("id:star")?.label === "Remove from starred")
  await app.press("id:star")
  await app.waitUntil(() => !app.shows("id:starred:Second"))
})

test("an open file's page shows the file's badge: name, folder, dot, and no star", async () => {
  const app = await launch()
  await app.press("id:space-switcher")
  await app.press("Open files")
  await app.press("id:file:thesis.typ")
  await app.waitFor("id:file-badge")
  expect(textOf(app, "id:file-name")).toBe("thesis.typ")
  expect(app.shows("— /home/me/docs")).toBe(true)
  expect(app.shows("id:file-dirty")).toBe(true)
  expect(app.shows("id:star")).toBe(false)
})

// Escape (InlineInput's keymap binding) is not driven: under `nsh test` a pressed Escape reaches neither the
// app's keymap nor the focused Input's onKeyDown while the field has the focus (tried both, 2026-12-10).
test("the file's name renames it in place: the stem is edited, a bad name is refused, Enter renames", async () => {
  const app = await launch()
  await app.press("id:space-switcher")
  await app.press("Open files")
  await app.press("id:file:thesis.typ")
  await app.waitFor("id:file-name")

  // The stem is edited; the extension stays beside the field.
  await app.press("id:file-name")
  await app.waitFor("id:rename-open-file")
  expect(app.value("id:rename-open-file")).toBe("thesis")
  expect(app.shows(".typ")).toBe(true)

  // A name with a slash says why, and isn't taken.
  await app.clear("id:rename-open-file")
  await app.type("id:rename-open-file", "a/b")
  await app.waitFor("The name can't contain / or \\")
  await app.submit("id:rename-open-file")
  await app.waitFor("id:file-name")
  expect(textOf(app, "id:file-name")).toBe("thesis.typ")

  // Enter renames: the extension stays.
  await app.press("id:file-name")
  await app.clear("id:rename-open-file")
  await app.type("id:rename-open-file", "notes")
  await app.submit("id:rename-open-file")
  await app.waitFor("Renamed to notes.typ")
  await app.waitUntil(() => textOf(app, "id:file-name") === "notes.typ")
  await app.waitFor("id:file:notes.typ")
})

test("an open file's page has the file menu in the header: Show in folder, Copy into workspace, Close file, no Delete", async () => {
  const app = await launch()
  await app.press("id:page:Second")
  await app.press("id:page-actions")
  await app.waitFor("Delete page…")
  expect(app.shows("Close file")).toBe(false)
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("Delete page…"))

  await app.press("id:space-switcher")
  await app.press("Open files")
  await app.press("id:file:thesis.typ")
  await app.waitFor("id:file-badge")
  await app.press("id:page-actions")
  await app.waitFor("Close file")
  expect(app.shows("Show in folder")).toBe(true)
  expect(app.shows("Copy into workspace")).toBe(true)
  expect(app.shows("Delete page…")).toBe(false)
  await app.press("Show in folder")
  await app.waitUntil(() => !app.shows("Close file"))
})
