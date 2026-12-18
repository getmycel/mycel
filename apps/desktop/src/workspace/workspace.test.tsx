// The workspace sidebar in the running app, over a workspace in memory
// (`fixture/SidebarFixture.vue`): the tree and what its rows do, the menus,
// drag to move, the switcher, open files, local folders and the settings.
import { expect, open, test } from "nsh/test"
import { zipStored } from "../dialogs/zip"
import { EXPANDED_KEY } from "./store"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const

async function launch(storage?: Record<string, string>) {
  const app = await open("./fixture/SidebarApp.tsx", { ...DESKTOP, storage })
  await app.waitFor("id:page:Second")
  return app
}

test("the tree shows the top level, folders open and close, and pressing a page opens it", async () => {
  const app = await launch()
  expect(app.shows("id:page:Notes")).toBe(true)
  expect(app.shows("id:page:Chapter 1")).toBe(false)

  await app.press("id:page:Notes:toggle")
  await app.waitFor("id:page:Chapter 1")
  expect(app.shows("id:page:Chapter 2")).toBe(true)
  // What was opened is remembered for the workspace.
  expect(JSON.parse(app.storage()[`${EXPANDED_KEY}:w1`] ?? "[]")).toEqual(["notes"])

  await app.press("id:page:Chapter 1")
  await app.waitFor("text:opened: c1")
  await app.press("id:page:Notes")
  await app.waitUntil(() => !app.shows("id:page:Chapter 1"))
})

test("opening a page in a closed folder opens the folder to show its row; closing it again stays closed", async () => {
  const app = await launch()
  // Sketch, starred from its row, then its folder closed again.
  await app.press("id:page:Ideas:toggle")
  await app.press("id:page-actions:Sketch")
  await app.press("Add to starred")
  await app.waitFor("id:starred:Sketch")
  await app.press("id:page:Ideas:toggle")
  await app.waitUntil(() => !app.shows("id:page:Sketch"))

  // Opened from Starred, as from the palette or a link: its row shows, marked.
  await app.press("id:starred:Sketch")
  await app.waitFor("text:opened: sketch")
  await app.waitFor("id:page:Sketch")
  expect(app.accessibility("id:page:Sketch")?.selected).toBe(true)
  expect(JSON.parse(app.storage()[`${EXPANDED_KEY}:w1`] ?? "[]")).toContain("ideas")

  // The user closes the folder around the open page: it stays closed.
  await app.press("id:page:Ideas:toggle")
  await app.waitUntil(() => !app.shows("id:page:Sketch"))
  await app.wait(100)
  expect(app.shows("id:page:Sketch")).toBe(false)
})

test("Ctrl-click opens a page beside, and Recent lists the latest once the tree is long", async () => {
  const app = await launch()
  await app.keyboard.down("mod")
  await app.press("id:page:Second")
  await app.keyboard.up("mod")
  await app.waitFor("text:opened: second beside")
  // Nine pages: Recent shows the five latest, the newest first.
  expect(app.shows("id:recent:Seventh")).toBe(true)
  expect(app.shows("id:recent:Fifth")).toBe(true)
  expect(app.shows("id:recent:Second")).toBe(false)
})

test("a new page and a new folder come from the sidebar", async () => {
  const app = await launch()
  await app.press("id:new-folder")
  await app.waitFor("id:page:New folder")
  await app.press("id:new-page")
  await app.waitFor("id:page:Untitled")
  expect(app.texts().some((t) => t.startsWith("opened: p"))).toBe(true)
})

test("the row menu renames in place, and an empty name lets the title follow the content", async () => {
  const app = await launch()
  await app.press("id:page-actions:Second")
  await app.press("Rename")
  await app.waitFor("id:rename")
  await app.type("id:rename", "Renamed")
  await app.submit("id:rename")
  await app.waitFor("id:page:Renamed")
  expect(app.shows("id:page:Second")).toBe(false)

  await app.press("id:page-actions:Renamed")
  await app.press("Rename")
  await app.waitFor("id:rename")
  await app.clear("id:rename")
  await app.submit("id:rename")
  // Titles that follow the content show the empty title: "Untitled".
  await app.waitFor("id:page:Untitled")
})

test("a page is starred from its menu and shows under Starred", async () => {
  const app = await launch()
  expect(app.shows("id:starred:Second")).toBe(false)
  await app.press("id:page-actions:Second")
  await app.press("Add to starred")
  await app.waitFor("id:starred:Second")
  await app.press("id:page-actions:Second")
  expect(app.shows("Remove from starred")).toBe(true)
  await app.press("Remove from starred")
  await app.waitUntil(() => !app.shows("id:starred:Second"))
})

test("Move up, Move down and Move out reorder the tree and say where the page went", async () => {
  const app = await launch()
  await app.press("id:page-actions:Third")
  expect(app.shows("Move up")).toBe(true)
  await app.press("Move up")
  await app.waitFor("Moved Third to the top level, position 3 of 8")
  const second = app.layout("id:page:Second")!
  const third = app.layout("id:page:Third")!
  expect(third.y).toBeLessThan(second.y)

  await app.press("id:page:Notes:toggle")
  await app.waitFor("id:page:Chapter 1")
  await app.press("id:page-actions:Chapter 1")
  await app.press("Move out of parent")
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Moved Chapter 1 to the top level")))
})

test("a right-click opens the row's menu", async () => {
  const app = await launch()
  await app.rightClick("id:page:Second")
  await app.waitFor("Move up")
  expect(app.shows("Open to the side")).toBe(true)
  await app.keyboard.press("escape")
})

test("delete asks first: Keep leaves the page, Delete takes the folder and what is in it", async () => {
  const app = await launch()
  let answer = "Keep folder"
  app.onDialog((dialog) => {
    expect(dialog.title).toBe("Delete this folder?")
    expect(dialog.message).toContain("“Notes” and the 2 items inside it")
    return answer
  })
  await app.press("id:page-actions:Notes")
  await app.press("Delete folder")
  await app.wait(100)
  expect(app.shows("id:page:Notes")).toBe(true)

  answer = "Delete folder"
  await app.press("id:page-actions:Notes")
  await app.press("Delete folder")
  await app.waitUntil(() => !app.shows("id:page:Notes"))
})

test("dragging a row onto a folder moves it inside, Escape cancels a drag", async () => {
  const app = await launch()
  const from = app.layout("id:page:Second")!
  const into = app.layout("id:page:Ideas")!

  // Held over the middle of Ideas: it will go inside, and the row is outlined.
  await app.dragAndHold("id:page:Second", { x: 0, y: into.y + into.height / 2 - (from.y + from.height / 2) })
  await app.waitFor("id:page-tree")
  await app.keyboard.press("escape")
  await app.drop()
  await app.wait(100)
  await app.press("id:page:Ideas:toggle")
  await app.waitFor("id:page:Sketch")
  expect(app.layout("id:page:Second")!.x).toBe(from.x)

  const ideas = app.layout("id:page:Ideas")!
  const second = app.layout("id:page:Second")!
  await app.drag("id:page:Second", { x: 0, y: ideas.y + ideas.height / 2 - (second.y + second.height / 2) })
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Moved Second to “Ideas”")))
})

test("the switcher groups Workspaces and what is on this device; switching, adding and removing a folder", async () => {
  const app = await launch()
  await app.press("id:space-switcher")
  await app.waitFor("Workspaces")
  expect(app.shows("On this device")).toBe(true)
  expect(app.shows("Open files")).toBe(true)
  expect(app.shows("projects")).toBe(true)
  expect(app.shows("Add folder…")).toBe(true)
  expect(app.shows("New workspace…")).toBe(true)

  // A folder: its documents list; the folder's name is the switcher's.
  await app.press("projects")
  await app.waitFor("id:project:report")
  expect(app.shows("id:project:letter")).toBe(true)
  expect(app.shows("id:page:Second")).toBe(false)

  // Opening one shows it as the page its file is linked to, and marks its row as the one open.
  expect(app.accessibility("id:project:report")?.selected).toBe(false)
  await app.press("id:project:report")
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("opened: p")))
  await app.waitUntil(() => app.accessibility("id:project:report")?.selected === true)
  expect(app.accessibility("id:project:letter")?.selected).toBe(false)

  await app.press("id:space-switcher")
  await app.press("Remove projects from the sidebar")
  await app.waitFor("id:page:Second")
})

test("open files are listed apart with a dot for unsaved changes; the menu shows, copies and closes", async () => {
  const app = await launch()
  await app.press("id:space-switcher")
  await app.press("Open files")
  await app.waitFor("id:file:thesis.typ")
  expect(app.shows("Each saves to its own file with Ctrl+S.")).toBe(true)
  expect(app.shows("id:dirty-dot")).toBe(true)

  await app.press("id:file-actions:thesis.typ")
  await app.press("Copy into workspace")
  await app.waitFor("Copied into the workspace")

  // Closing asks, as there are unsaved changes; Cancel keeps it open.
  let answer = "Cancel"
  app.onDialog((dialog) => {
    expect(dialog.title).toBe("Close file")
    return answer
  })
  await app.press("id:file-actions:thesis.typ")
  await app.press("Close file")
  await app.wait(100)
  expect(app.shows("id:file:thesis.typ")).toBe(true)
  answer = "Don't save"
  await app.press("id:file-actions:thesis.typ")
  await app.press("Close file")
  await app.waitUntil(() => !app.shows("id:file:thesis.typ"))
  // With the last file closed, the sidebar is back on the workspace.
  await app.waitFor("id:page:Second")
})

test("the workspace dialog renames a workspace", async () => {
  const app = await launch()
  await app.press("id:workspace-settings")
  await app.waitFor("id:workspace-dialog")
  expect(app.value("id:workspace-name")).toBe("Mycel")
  expect(app.shows("Delete workspace…")).toBe(true)
  await app.clear("id:workspace-name")
  await app.type("id:workspace-name", "Home")
  await app.press("id:workspace-save")
  await app.waitUntil(() => !app.shows("id:workspace-dialog"))
  await app.press("id:space-switcher")
  await app.waitFor("Home")
  await app.keyboard.press("escape")
  // The name stays: the dialog opens on it again.
  await app.press("id:workspace-settings")
  await app.waitFor("id:workspace-dialog")
  expect(app.value("id:workspace-name")).toBe("Home")
})

test("a new workspace takes a name and is switched to", async () => {
  const app = await launch()
  await app.press("id:space-switcher")
  await app.press("New workspace…")
  await app.waitFor("New workspace")
  expect(app.enabled("id:workspace-save")).toBe(false)
  await app.type("id:workspace-name", "Thesis")
  await app.press("id:workspace-save")
  await app.waitUntil(() => app.texts().includes("Thesis"))
  // Its own pages: none yet.
  await app.waitFor("No pages yet.")
})

test("Join a synced workspace… in the switcher makes a new workspace from the server and switches to it", async () => {
  const app = await launch()
  // The open workspace's settings only turn sync on for it: joining isn't there.
  await app.press("id:workspace-settings")
  await app.waitFor("id:workspace-dialog")
  expect(app.shows("id:sync-enable")).toBe(true)
  expect(app.shows("Join as a new workspace")).toBe(false)
  await app.press("id:workspace-cancel")
  await app.waitUntil(() => !app.shows("id:workspace-dialog"))

  await app.press("id:space-switcher")
  await app.press("Join a synced workspace…")
  await app.waitFor("id:join-dialog")
  expect(app.shows("id:workspace-dialog")).toBe(false)
  expect(app.enabled("id:join-submit")).toBe(false)
  await app.type("id:join-server", "https://sync.example.com")
  await app.type("id:join-id", "abc123")
  await app.type("id:join-name", "Laptop")
  // The admin's command names the workspace (the device key is Rust's, not stood in here).
  expect(app.value("id:join-command")).toContain("mycel-server add-member abc123 ")
  await app.press("id:join-submit")
  await app.waitUntil(() => !app.shows("id:join-dialog"))
  // The new workspace is open, with the pages the server brought.
  await app.waitFor("id:page:From the laptop")
  expect(app.shows("id:page:Second")).toBe(false)
  await app.press("id:space-switcher")
  await app.waitFor("Laptop")
})

// ---- Import (main's Import menu and sidebar drops) -------------------------------

test("Import → Typst document takes a .zip with the files the document uses: the page is named after the zip and opened", async () => {
  const app = await launch()
  // A zip as `.mycel` export or a file manager makes it: the files at its top.
  const zip = zipStored([
    { path: "main.typ", data: new TextEncoder().encode("= Paper") },
    { path: "refs.bib", data: new TextEncoder().encode("@book{a}") },
    { path: ".hidden", data: new Uint8Array([1]) },
  ])
  app.onPick(() => [{ name: "paper.zip", data: zip }])
  await app.press("id:import")
  await app.press("Typst document, .mycel or .zip…")
  await app.waitFor("id:page:paper")
  await app.waitFor("text:Imported paper with 1 file (1 left out)")
  expect(app.texts()).not.toContain("opened: nothing")
  // The dialog offered what main's Import offers for Typst.
  const pick = app.picks().at(-1)!
  expect(pick.kind).toBe("files")
  expect(pick.multiple).toBe(true)
  expect(pick.filters?.[0]?.extensions).toContain("mycel")
})

test("Import → Word document converts it; a cancelled dialog makes nothing", async () => {
  const app = await launch()
  app.onPick(() => null)
  await app.press("id:import")
  await app.press("Word document (.docx)…")
  await app.wait(100)
  expect(app.shows("id:page:report")).toBe(false)

  app.onPick(() => [{ name: "report.docx", data: new Uint8Array([80, 75, 3, 4]) }])
  await app.press("id:import")
  await app.press("Word document (.docx)…")
  await app.waitFor("id:page:report")
  await app.waitFor("text:Imported report. 1 comment left out")
})

test("Import → Folder… makes a page of the folder's document with every file beside it, named after the folder", async () => {
  const app = await launch()
  await app.press("id:import")
  await app.press("Folder…")
  await app.waitFor("id:page:thesis")
  await app.waitFor("text:Imported thesis with 2 files")
})

test("files dropped on the sidebar become a page; dropped on the page view, nothing is imported", async () => {
  const app = await launch()
  // No view around the page view takes file drops: they are refused (main's `useFileDropGuard`).
  let refused = ""
  await app.dropFiles("id:opened", ["file:///home/me/drop/memo"]).catch((error: Error) => (refused = error.message))
  expect(refused).toContain("listens to `onFileDrop`")
  await app.wait(100)
  expect(app.shows("id:page:memo")).toBe(false)
  expect(app.texts().some((t) => t.startsWith("Imported"))).toBe(false)

  await app.dropFiles("id:page:Second", ["file:///home/me/drop/memo"])
  await app.waitFor("id:page:memo")
  await app.waitFor("text:Imported memo with 1 file")
})

// The headless runner has no data folder, so Rust refuses the window's reads of the pages and the
// workspaces: the failure a real install has with an unreadable data folder.
test("a failed read of the pages says so in the tree, as an alert, not as an empty tree", async () => {
  const app = await open("../../App.tsx", DESKTOP)
  await app.waitFor("id:tree-error")
  const alert = app.accessibility("id:tree-error")
  expect(alert?.role).toBe("alert")
  expect(alert?.name.startsWith("Couldn't read the pages:")).toBe(true)
  expect(app.shows("No pages yet.")).toBe(false)
})
