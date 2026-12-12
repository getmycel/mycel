import { expect, test } from "nsh/test"
import { notNative } from "../native/not-native"
import { memoryBackend } from "./memory"
import { createWorkspaceStore, type WorkspaceHooks } from "./store"

const seed = [
  { id: "a", kind: "folder" as const, title: "Notes", order: 1 },
  { id: "a1", parentId: "a", title: "Inside", order: 1 },
  { id: "b", title: "Second", order: 2 },
]

async function started(hooks: WorkspaceHooks = {}) {
  const backend = memoryBackend({ pages: seed })
  const store = createWorkspaceStore(backend, hooks)
  await store.start()
  return { backend, store }
}

test("a new page is made at the top, opened, and a new page inside a folder opens its container", async () => {
  const opened: string[] = []
  const { store } = await started({ open: (id) => opened.push(id) })
  const top = await store.addNode(null, "page")
  expect(store.get(top!)?.parentId).toBeNull()
  expect(opened).toEqual([top!])
  const inside = await store.addNode("a", "page")
  expect(store.expanded.value.has("a")).toBe(true)
  expect(store.get(inside!)?.parentId).toBe("a")
  const folder = await store.addNode(null, "folder")
  expect(store.get(folder!)?.kind).toBe("folder")
  expect(opened.length).toBe(2)
})

test("rename keeps the name; an empty name lets the title follow the content again", async () => {
  const { store } = await started()
  await store.rename("b", "  Renamed ")
  expect(store.get("b")?.title).toBe("Renamed")
  expect(store.get("b")?.titleSource).toBe("manual")
  await store.rename("b", "   ")
  expect(store.get("b")?.titleSource).toBe("auto")
})

test("moving into itself is refused with a word; a move says where it went", async () => {
  const { store } = await started()
  expect(await store.move("a", "a1")).toBe(false)
  expect(store.message.value).toBe("Can't move Notes into itself")
  expect(await store.move("b", "a")).toBe(true)
  expect(store.get("b")?.parentId).toBe("a")
  expect(store.message.value).toBe("Moved Second to “Notes”, position 2 of 2")
})

test("Move up, down and out", async () => {
  const { store } = await started()
  const top = () => store.rows.value.filter((r) => r.page.parentId === null).map((r) => r.page.id)
  await store.moveStep("b", "up")
  expect(top()).toEqual(["b", "a"])
  await store.moveStep("b", "down")
  expect(top()).toEqual(["a", "b"])
  await store.moveStep("a1", "out")
  expect(store.get("a1")?.parentId).toBeNull()
})

test("a drop moves the page and opens the folder it went into", async () => {
  const { store } = await started()
  expect(await store.drop("b", { target: "a", where: "inside" })).toBe(true)
  expect(store.get("b")?.parentId).toBe("a")
  expect(store.expanded.value.has("a")).toBe(true)
})

test("star puts a page under Starred", async () => {
  const { store } = await started()
  expect(store.starred.value).toEqual([])
  await store.star("b", true)
  expect(store.starred.value.map((p) => p.id)).toEqual(["b"])
  await store.star("b", false)
  expect(store.starred.value).toEqual([])
})

test("delete asks first; keeping leaves everything, deleting takes the folder's pages and closes them", async () => {
  const asked: [string, number][] = []
  const removed: string[][] = []
  let agree = false
  const { store } = await started({
    confirmDelete: async (page, inside) => {
      asked.push([page.id, inside])
      return agree
    },
    removed: (ids) => void removed.push([...ids].sort()),
  })
  expect(await store.remove("a")).toBe(false)
  expect(store.pages.value.length).toBe(3)
  agree = true
  expect(await store.remove("a")).toBe(true)
  expect(asked).toEqual([["a", 1], ["a", 1]])
  expect(removed).toEqual([["a", "a1"]])
  expect(store.pages.value.map((p) => p.id)).toEqual(["b"])
})

test("the index follows another app's edits", async () => {
  const { backend, store } = await started()
  backend.edit((pages) => [...pages, { id: "n", kind: "page", parentId: null, order: 9, starred: false, title: "From elsewhere", file: null, updatedAt: 1 }])
  await store.refresh()
  expect(store.get("n")?.title).toBe("From elsewhere")
})

test("open files are listed apart from the tree; closing asks about unsaved changes, then the file stays", async () => {
  const answers: string[] = []
  let dirty = true
  const closed: string[][] = []
  const backend = memoryBackend({ pages: seed })
  const store = createWorkspaceStore(backend, {
    dirty: () => dirty,
    askClose: async (_id, name) => {
      answers.push(name)
      return dirty ? "cancel" : "discard"
    },
    removed: (ids) => void closed.push([...ids]),
  })
  await store.start()
  const id = await store.openFile("/docs/thesis.typ")
  expect(store.files.value.map((p) => p.file)).toEqual(["/docs/thesis.typ"])
  expect(store.rows.value.some((r) => r.page.id === id)).toBe(false)
  expect(await store.closeFile(id!)).toBe(false)
  expect(answers).toEqual(["thesis.typ"])
  dirty = false
  expect(await store.closeFile(id!)).toBe(true)
  expect(backend.log.closed).toEqual(["/docs/thesis.typ"])
  expect(store.files.value).toEqual([])
  expect(closed).toEqual([[id!]])
  await store.showInFolder(id!) // gone: nothing happens
  expect(backend.log.revealed).toEqual([])
})

test("an open file's page can be shown in its folder and copied into the workspace", async () => {
  const opened: string[] = []
  const backend = memoryBackend({ pages: seed })
  const store = createWorkspaceStore(backend, { open: (id) => opened.push(id) })
  await store.start()
  const id = (await store.openFile("/docs/a.typ"))!
  await store.showInFolder(id)
  expect(backend.log.revealed).toEqual(["/docs/a.typ"])
  const copy = await store.copyIntoWorkspace(id)
  expect(backend.log.copied).toEqual(["/docs/a.typ"])
  expect(store.get(copy!)?.file).toBeNull()
  expect(opened.at(-1)).toBe(copy)
})

test("opening a file shows Open files, unless the shown folder lists it", async () => {
  const { store } = await started()
  await store.openFile("/docs/a.typ")
  expect(store.space.value).toBe("files")
  store.show("mycel")
  await store.openFile("/docs/a.typ")
  expect(store.space.value).toBe("files")
})

test("the open space falls back to the workspace once the last file is closed", async () => {
  const { store } = await started()
  const id = (await store.openFile("/docs/a.typ"))!
  store.show("files")
  expect(store.space.value).toBe("files")
  await store.closeFile(id)
  expect(store.space.value).toBe("mycel")
})

test("a facade stub that isn't native yet is a quiet word, not a failure", async () => {
  const backend = memoryBackend({ pages: seed })
  backend.createPage = () => notNative("workspace.createPage")
  backend.listWorkspaces = () => notNative("workspace.listWorkspaces")
  const store = createWorkspaceStore(backend)
  await store.start()
  expect(store.workspaces.value).toEqual([])
  expect(await store.addNode(null, "page")).toBeUndefined()
  expect(store.message.value).toBe("Make the page isn't available yet")
})

test("an imported document becomes a page of the tree, shown, with what the conversion left out said", async () => {
  const opened: string[] = []
  const backend = memoryBackend({
    pages: seed,
    imports: [{ source: "= Report", title: "Report", files: [], references: [], notes: ["1 footnote left out"] }, null],
  })
  const store = createWorkspaceStore(backend, { open: (id) => opened.push(id) })
  await store.start()
  const id = await store.importDocument()
  expect(backend.log.imported).toEqual(["Report"])
  expect(store.get(id!)?.file).toBeNull()
  expect(opened.at(-1)).toBe(id)
  expect(store.message.value).toBe("Imported Report. 1 footnote left out")
  // Cancelled: nothing is made.
  expect(await store.importDocument()).toBeUndefined()
  expect(backend.log.imported).toEqual(["Report"])
})

test("renaming an open file keeps its extension, and its page follows the new name", async () => {
  const { backend, store } = await started()
  const id = (await store.openFile("/docs/a.typ"))!
  expect(await store.renameFile(id, "b.typ")).toBe(true)
  expect(store.get(id)?.file).toBe("/docs/b.typ")
  expect(await store.renameFile(id, "b.mycel")).toBe(false)
  expect(backend.pages().find((p) => p.id === id)?.file).toBe("/docs/b.typ")
})

test("a page made from a template's starter is a page of the tree, revealed, shown, and says so", async () => {
  const opened: string[] = []
  const backend = memoryBackend({ pages: seed })
  const store = createWorkspaceStore(backend, { open: (id) => opened.push(id) })
  await store.start()
  const id = await store.addFromTemplate("ieee", "= Paper", [{ path: "refs.bib", data: new Uint8Array([1]) }])
  expect(backend.log.imported).toEqual(["ieee"])
  expect(store.get(id!)?.file).toBeNull()
  expect(opened.at(-1)).toBe(id)
  expect(store.message.value).toBe("New page from ieee")
  // A refused page is a message, not a page.
  backend.importPage = () => notNative("workspace.importPage")
  expect(await store.addFromTemplate("x", "", [])).toBeUndefined()
  expect(store.message.value).toBe("Make the page isn't available yet")
  expect(opened.length).toBe(1)
})

test("dropped files are read and imported as a page; where drops can't be read yet, that is said", async () => {
  const opened: string[] = []
  const backend = memoryBackend({
    pages: seed,
    dropped: { "/drop/memo": [{ path: "memo/main.typ", data: new TextEncoder().encode("= Memo") }] },
  })
  const store = createWorkspaceStore(backend, { open: (id) => opened.push(id) })
  await store.start()
  const id = await store.importDropped(["/drop/memo"])
  expect(backend.log.importedPages).toEqual([{ title: "memo", source: "= Memo", files: [] }])
  expect(opened).toEqual([id!])
  expect(store.message.value).toBe("Imported memo")
  // A drop that reads nothing (only big files or links) says so.
  expect(await store.importDropped(["/drop/big.mp4"])).toBeUndefined()
  expect(store.message.value).toBe("Nothing to import from what was dropped: links, .git and files over 25 MB are left out")

  const without = memoryBackend({ pages: seed })
  const plain = createWorkspaceStore(without)
  await plain.start()
  expect(await plain.importDropped(["/drop/memo"])).toBeUndefined()
  expect(plain.message.value).toBe("Import dropped files isn't available yet")
  expect(without.log.imported).toEqual([])
})

test("a folder's import takes every file in it, opens nothing, and converts a lone Word document", async () => {
  const bytes = (text: string) => new TextEncoder().encode(text)
  const backend = memoryBackend({
    pages: seed,
    picks: ["/home/thesis", "/home/memo", "/home/empty"],
    dropped: {
      "/home/thesis": [
        { path: "thesis/img/a.png", data: bytes("png") },
        { path: "thesis/main.typ", data: bytes("= T") },
        { path: "thesis/notes.txt", data: bytes("unused") },
      ],
      "/home/memo": [{ path: "memo/memo.docx", data: bytes("PK") }],
      "/home/empty": [],
    },
    convert: async (name) => ({ source: `= ${name}`, files: [], references: [], notes: [] }),
  })
  const store = createWorkspaceStore(backend)
  await store.start()
  await store.importFolder()
  // Main's folder import: the files the document doesn't name come along too.
  expect(backend.log.importedPages).toEqual([{ title: "thesis", source: "= T", files: ["img/a.png", "notes.txt"] }])
  expect(store.message.value).toBe("Imported thesis with 2 files")
  // Nothing was opened to read it, so there is nothing to close.
  expect(backend.log.closed).toEqual([])

  await store.importFolder()
  expect(backend.log.importedPages.at(-1)).toEqual({ title: "memo", source: "= memo.docx", files: [] })

  expect(await store.importFolder()).toBeUndefined()
  expect(store.message.value).toBe("Nothing to import from that folder: links, .git and files over 25 MB are left out")
  expect(backend.log.imported).toEqual(["thesis", "memo"])
})

test("a failed read of the pages or the workspaces is kept for the tree to say, and a good read clears it", async () => {
  const backend = memoryBackend({ pages: seed })
  let pagesFail = true
  let workspacesFail = true
  const listPages = backend.listPages
  const listWorkspaces = backend.listWorkspaces
  backend.listPages = async () => {
    if (pagesFail) throw new Error("the index is locked")
    return listPages()
  }
  backend.listWorkspaces = async () => {
    if (workspacesFail) throw new Error("no workspaces file")
    return listWorkspaces()
  }
  const store = createWorkspaceStore(backend)
  await store.start()
  expect(store.pages.value).toEqual([])
  expect(store.readError.value).toBe("Couldn't read the pages: Error: the index is locked")

  pagesFail = false
  await store.refresh()
  expect(store.pages.value.length).toBe(seed.length)
  expect(store.readError.value).toBe("Couldn't read the workspaces: Error: no workspaces file")

  workspacesFail = false
  await store.switchTo("w1")
  expect(store.readError.value).toBeNull()
})

test("a workspace call Rust doesn't have yet is no read error", async () => {
  const backend = memoryBackend({ pages: seed })
  backend.listWorkspaces = () => notNative("Workspaces.list")
  const store = createWorkspaceStore(backend)
  await store.start()
  expect(store.readError.value).toBeNull()
})
