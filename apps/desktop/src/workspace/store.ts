// The workspace as the sidebar sees it: the page index, which tree items are
// expanded, the workspaces on this device, the place the sidebar shows
// (the workspace, the open files, or a local folder) and the actions on all
// of them. One store per window, made from a `WorkspaceBackend`; components
// get it as a prop, which keeps a test's fixture free to hand in its own.
//
// Every action catches its own failure and says it (`say`: a toast, as main's
// `notify`, and `message`): a facade function Rust doesn't have yet
// (`NotNative`) is a quiet "isn't available yet", never an exception in a handler.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { Storage } from "nsh"
import { computed, ref, shallowRef } from "nsh-vue"
import { notify } from "../dialogs/toasts"
import { isNotNative } from "../native/not-native"
import type { FolderProject } from "../native/project"
import type { NodeKind, PageMeta, WorkspaceEntry, WorkspaceSettings } from "../native/workspace"
import { announceText } from "../shell/announcer"
import type { WorkspaceBackend } from "./backend"
import { ImportError, entryOf, importedMessage, readImport, type ImportEntry, type ImportKind, type ImportedPage } from "./importFiles"
import { pickImportFiles } from "./pickImport"
import {
  containersOf,
  descendantCount,
  dropMove,
  isWithin,
  nameOf,
  openFiles as openFilePages,
  recent as recentPages,
  starred as starredPages,
  stepTarget,
  subtreeOf,
  visibleRows,
  type MoveStep,
  type Spot,
} from "./tree"

export const EXPANDED_KEY = "mycel:nsh-expanded"
export const SPACE_KEY = "mycel:nsh-space"

/** What the sidebar lists: the workspace's pages, the open files, or a local folder (its path). */
export type Space = "mycel" | "files" | (string & {})

export type FolderStatus = "idle" | "loading" | "ready" | "error"

/** What the window does for the store: showing and closing pages is the window's. */
export interface WorkspaceHooks {
  /** Show page `id` in the focused pane (`side`: in the other pane). */
  open?(id: string, side?: boolean): void
  /** These pages are gone (deleted, or a closed file): close them wherever shown. */
  removed?(ids: readonly string[]): void | Promise<void>
  /** The window is about to switch workspace: let its open pages go. */
  leaving?(): void | Promise<void>
  /** Whether open file page `id` has unsaved changes. */
  dirty?(id: string): boolean
  /**
   * Closing open file page `id` with unsaved changes: `"save"` saves it first,
   * `"discard"` closes without, `"cancel"` keeps it. Without this, it closes.
   */
  askClose?(id: string, name: string): Promise<"save" | "discard" | "cancel">
  /** Saves open file page `id` to its file. */
  save?(id: string): Promise<void>
  /** Writes the editor's pending edits now (before a page is copied). */
  flush?(): void
  /** Asks before deleting; resolves whether to go on. */
  confirmDelete?(page: PageMeta, descendants: number): Promise<boolean>
  /** Asks before deleting the open workspace (`pages` pages in it). */
  confirmDeleteWorkspace?(name: string, pages: number): Promise<boolean>
}

const FALLBACK_SETTINGS: WorkspaceSettings = { editorLook: "template" }

export function createWorkspaceStore(backend: WorkspaceBackend, hooks: WorkspaceHooks = {}) {
  const pages = shallowRef<readonly PageMeta[]>([])
  const workspaces = shallowRef<readonly WorkspaceEntry[]>([])
  const entry = shallowRef<WorkspaceEntry | null>(null)
  /** The workspace dialog: a new workspace's name, joining one another device syncs, or the open one's settings. */
  const dialog = shallowRef<{ kind: "new-workspace" } | { kind: "join-workspace" } | { kind: "settings" } | null>(null)
  const settings = shallowRef<WorkspaceSettings>(FALLBACK_SETTINGS)
  const expanded = shallowRef<ReadonlySet<string>>(new Set())
  const space = shallowRef<Space>("mycel")
  const folders = shallowRef<readonly string[]>([])
  const projects = shallowRef<readonly FolderProject[]>([])
  const projectStatus = shallowRef<FolderStatus>("idle")
  const projectError = ref("")
  /** The last thing the store said. */
  const message = ref("")
  /** Why the page index or the workspaces couldn't be read last time, `null` once they were. */
  const pagesError = ref<string | null>(null)
  const workspacesError = ref<string | null>(null)
  /** Whether the page index was read at least once (or failed to be): until then nobody knows if the workspace has pages. */
  const listed = ref(false)
  /** What the tree says in place of its rows' empty state (main's "Couldn't read the folder"), `null` while both read. */
  const readError = computed(() => pagesError.value ?? workspacesError.value)
  /** The row being renamed. */
  const renaming = ref<string | null>(null)

  /**
   * Says `text` as main's `notify` does a workspace action's outcome: a toast
   * (an alert, read as it shows), longer for an `"error"`. A new page or
   * folder is only announced: its row appearing, opened, is what the eye
   * needs (main says nothing of it). A background read that failed (the
   * pages, the workspaces) is only logged: nobody asked for it, and a toast at
   * startup would cover the header.
   */
  const say = (text: string, how: "toast" | "error" | "announce" | "log" = "toast") => {
    message.value = text
    if (how === "announce") announceText(text)
    else if (how === "log") console.warn(text)
    else notify(text, how === "error")
  }

  /** Runs `action`, saying its failure instead of throwing it; `undefined` when it failed. */
  async function attempt<T>(what: string, action: () => Promise<T>, quietWhenNotNative = false): Promise<T | undefined> {
    try {
      return await action()
    } catch (error) {
      if (quietWhenNotNative && isNotNative(error)) return undefined
      if (isNotNative(error)) say(`${capital(what)} isn't available yet`)
      else say(`Couldn't ${what}: ${String(error)}`, "error")
      return undefined
    }
  }

  /** Runs `action`, saying its failure; whether it went through (for actions with no result). */
  async function ran(what: string, action: () => Promise<unknown>): Promise<boolean> {
    let ok = false
    await attempt(what, async () => {
      await action()
      ok = true
    })
    return ok
  }

  // ---- The index ----------------------------------------------------------

  /** What the open workspace's per-device UI state is kept under: its id. */
  const prefix = () => entry.value?.id ?? ""

  async function refresh(): Promise<void> {
    try {
      pages.value = await backend.listPages()
      pagesError.value = null
    } catch (error) {
      pages.value = []
      // Said in the tree (`readError`), not as a toast: nobody asked for the read.
      pagesError.value = `Couldn't read the pages: ${String(error)}`
      say(pagesError.value, "log")
    } finally {
      listed.value = true
    }
  }

  const rows = computed(() => visibleRows(pages.value, expanded.value))
  const starred = computed(() => starredPages(pages.value))
  const recent = computed(() => recentPages(pages.value))
  const files = computed(() => openFilePages(pages.value))
  const get = (id: string) => pages.value.find((p) => p.id === id)

  // ---- Expanded items, per workspace --------------------------------------

  async function loadExpanded(): Promise<void> {
    let ids: string[] = []
    try {
      const raw = await Storage.getItem(`${EXPANDED_KEY}:${prefix()}`)
      const parsed: unknown = raw ? JSON.parse(raw) : []
      if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === "string")
    } catch {
      // Unreadable or no storage: everything starts closed.
    }
    expanded.value = new Set(ids)
  }

  function setExpanded(next: ReadonlySet<string>): void {
    expanded.value = next
    Storage.setItem(`${EXPANDED_KEY}:${prefix()}`, JSON.stringify([...next])).catch((error: unknown) =>
      console.warn("couldn't remember the expanded pages:", error),
    )
  }

  function toggle(id: string): void {
    const next = new Set(expanded.value)
    if (!next.delete(id)) next.add(id)
    setExpanded(next)
  }

  /** Opens every container of page `id`, so its row shows. */
  function reveal(id: string): void {
    const need = containersOf(pages.value, id).filter((c) => !expanded.value.has(c))
    if (need.length) setExpanded(new Set([...expanded.value, ...need]))
  }

  // ---- Page actions -------------------------------------------------------

  /** A new page opens in the focused pane; a new folder appears in the tree. */
  async function addNode(parentId: string | null, kind: NodeKind): Promise<string | undefined> {
    const id = await attempt(kind === "folder" ? "make the folder" : "make the page", () =>
      backend.createPage(kind === "folder" ? "New folder" : "Untitled", { parentId, kind }),
    )
    if (id === undefined) return undefined
    if (parentId !== null && !expanded.value.has(parentId)) toggle(parentId)
    await refresh()
    say(kind === "folder" ? "New folder" : "New page", "announce")
    if (kind === "page") hooks.open?.(id)
    return id
  }

  /** An empty name lets the title follow the first heading again. */
  async function rename(id: string, title: string): Promise<void> {
    const name = title.trim()
    await attempt("rename it", () => (name ? backend.renamePage(id, name) : backend.followContent(id)))
    await refresh()
  }

  async function move(id: string, parentId: string | null, beforeId?: string): Promise<boolean> {
    const node = get(id)
    if (!node) return false
    const moved = await attempt("move it", () => backend.movePage(id, parentId, beforeId))
    if (moved === undefined) return false
    if (!moved) {
      say(`Can't move ${node.title} into itself`, "error")
      return false
    }
    await refresh()
    const parent = parentId === null ? undefined : get(parentId)?.title
    const siblings = pages.value.filter((p) => p.parentId === parentId && p.file === null).sort((a, b) => a.order - b.order)
    const position = siblings.findIndex((p) => p.id === id) + 1
    say(`Moved ${node.title} to ${parent ? `“${parent}”` : "the top level"}, position ${position} of ${siblings.length}`)
    return true
  }

  function moveStep(id: string, step: MoveStep): Promise<boolean> {
    const target = stepTarget(pages.value, id, step)
    return target ? move(id, target.parentId, target.beforeId) : Promise.resolve(false)
  }

  /** The drag of `id` was dropped at `spot`. */
  async function drop(id: string, spot: Spot): Promise<boolean> {
    const target = dropMove(pages.value, id, spot)
    if (!target) return false
    if (target.reveal !== undefined && !expanded.value.has(target.reveal)) toggle(target.reveal)
    return move(id, target.parentId, target.beforeId)
  }

  async function star(id: string, starred: boolean): Promise<void> {
    await attempt(starred ? "star it" : "unstar it", () => backend.setStarred(id, starred))
    await refresh()
  }

  /** Deletes page or folder `id` with what is in it, after the window confirmed. */
  async function remove(id: string): Promise<boolean> {
    const page = get(id)
    if (!page) return false
    const inside = descendantCount(pages.value, id)
    if (hooks.confirmDelete && !(await hooks.confirmDelete(page, inside))) return false
    const doomed = subtreeOf(pages.value, id).map((p) => p.id)
    // The pages' documents must let go before they can be deleted.
    await hooks.removed?.(doomed)
    const done = await ran(page.kind === "folder" ? "delete the folder" : "delete the page", () => backend.deletePage(id))
    await refresh()
    if (done) say(`Deleted ${page.title}`)
    return done
  }

  // ---- Open files ---------------------------------------------------------

  /**
   * Makes (or finds) the page linked to file `path` and shows it, with the sidebar where the file
   * is listed (`showFile`); `null` where Rust can't link yet (`quiet`: without saying so).
   */
  async function openFile(path: string, side = false, quiet = false): Promise<string | null> {
    const id = await attempt("open the file", () => backend.linkPage(path), quiet)
    if (id === undefined) return null
    await refresh()
    showFile(path)
    hooks.open?.(id, side)
    return id
  }

  /**
   * Points the sidebar at where open file `path` is listed: the shown local folder when the file is
   * in it (scanned again, so a file just saved there shows), else "Open files". Without this a file
   * opened from the file manager, or a page saved to a file, left the sidebar's list unseen.
   */
  function showFile(path: string): void {
    const dir = folder.value
    if (dir !== null && path.startsWith(dir.endsWith("/") ? dir : `${dir}/`)) void refreshProjects()
    else if (space.value !== "files") show("files")
  }

  /** Closes open file `id` (the file stays on disk), after asking about unsaved changes. */
  async function closeFile(id: string): Promise<boolean> {
    const page = get(id)
    if (!page?.file) return false
    if (hooks.dirty?.(id) && hooks.askClose) {
      const answer = await hooks.askClose(id, nameOf(page.file))
      if (answer === "cancel") return false
      if (answer === "save") await hooks.save?.(id)
    }
    await hooks.removed?.([id])
    const closed = await ran("close the file", async () => {
      await backend.closeFile(page.file!)
      await backend.deletePage(id)
    })
    await refresh()
    if (closed) say(`Closed ${nameOf(page.file)}`)
    return closed
  }

  async function showInFolder(id: string): Promise<void> {
    const path = get(id)?.file
    if (path) await attempt("show it in the folder", () => backend.revealInFolder(path))
  }

  /** A workspace page made from open file `id`, shown; the file stays open. */
  async function copyIntoWorkspace(id: string): Promise<string | undefined> {
    const path = get(id)?.file
    if (!path) return undefined
    // The copy is the page as it is here, edits still waiting included.
    hooks.flush?.()
    const copy = await attempt("copy it into the workspace", () => backend.copyIntoWorkspace(path))
    if (copy === undefined) return undefined
    await refresh()
    reveal(copy)
    say("Copied into the workspace")
    hooks.open?.(copy)
    return copy
  }

  /** Renames open file `id`'s file to `name` (same folder and extension); its page follows. */
  async function renameFile(id: string, name: string): Promise<boolean> {
    const path = get(id)?.file
    const next = name.trim()
    if (!path || !next || next === nameOf(path)) return false
    const to = await attempt("rename the file", () => backend.renameFile(path, next))
    if (to === undefined) return false
    await refresh()
    say(`Renamed to ${nameOf(to)}`)
    return true
  }

  /** Asks for a `.docx`, Markdown, `.typ` or `.mycel` file and makes a workspace page of a copy of it, shown. */
  async function importDocument(): Promise<string | undefined> {
    const document = await attempt("import the file", () => backend.importDialog())
    if (!document) return undefined
    const title = document.title || "Untitled"
    const id = await attempt("import the file", () => backend.importPage(title, document.source, document.files))
    if (id === undefined) return undefined
    await refresh()
    reveal(id)
    say(`Imported ${title}${document.notes.length ? `. ${document.notes.join(", ")}` : ""}`)
    hooks.open?.(id)
    return id
  }

  /**
   * Makes a workspace page of `entries` (picked, dropped or a folder's: zips
   * unpacked, a `.docx` or Markdown file converted, the main document chosen as
   * main's `planImport` does), shown; `undefined` when nothing came of it
   * (`message` says why). `preferred` is the main document's path, when known.
   */
  async function importEntries(entries: readonly ImportEntry[], preferred?: string, notes: readonly string[] = []): Promise<string | undefined> {
    if (!entries.length) return undefined
    let page: ImportedPage
    try {
      page = await readImport(entries, backend.convertDocument, preferred)
    } catch (error) {
      say(error instanceof ImportError ? error.message : `Couldn't import that: ${String(error)}`, "error")
      return undefined
    }
    const id = await attempt("import the files", () => backend.importPage(page.title, page.source, page.files))
    if (id === undefined) return undefined
    await refresh()
    reveal(id)
    say(importedMessage({ ...page, notes: [...page.notes, ...notes] }))
    hooks.open?.(id)
    return id
  }

  /** Asks for files of `kind` with the system's dialog and imports them as a page. */
  async function importPicked(kind: ImportKind): Promise<string | undefined> {
    const entries = await attempt("import the files", () => pickImportFiles(kind))
    return entries ? importEntries(entries) : undefined
  }

  /**
   * Imports what `readDroppedFiles` gives for `paths` as a page; when it gives
   * nothing (empty folders, only files left out), says so.
   */
  async function importRead(paths: readonly string[], action: string, from: string): Promise<string | undefined> {
    const files = await attempt(action, () => backend.readDroppedFiles(paths))
    if (!files) return undefined
    if (!files.length) {
      say(`Nothing to import from ${from}: links, .git and files over 25 MB are left out`, "error")
      return undefined
    }
    return importEntries(files.map((f) => entryOf(f.path, f.data)))
  }

  /** Imports files and folders dropped on the sidebar (absolute paths) as a page. */
  async function importDropped(paths: readonly string[]): Promise<string | undefined> {
    if (!paths.length) return undefined
    return importRead(paths, "import dropped files", "what was dropped")
  }

  /**
   * Asks for a folder and imports it as a page, as main's folder import does:
   * every file in it comes along (a drop's limits, `readDroppedFiles`), its
   * Typst document chosen as main's `planImport` does, or a lone `.docx` or
   * Markdown file converted. Nothing is opened or put in Recent.
   */
  async function importFolder(): Promise<string | undefined> {
    const dir = await attempt("import the folder", () => backend.pickFolder())
    return dir ? importRead([dir], "import the folder", "that folder") : undefined
  }

  /**
   * Makes a workspace page titled `title` from Typst `source` and its `files` (a template's starter), shown;
   * `undefined` when it couldn't be made (`message` says why).
   */
  async function addFromTemplate(title: string, source: string, files: readonly { path: string; data: Uint8Array }[]): Promise<string | undefined> {
    const id = await attempt("make the page", () => backend.importPage(title, source, files))
    if (id === undefined) return undefined
    await refresh()
    reveal(id)
    say(`New page from ${title}`)
    hooks.open?.(id)
    return id
  }

  // ---- Where the sidebar looks --------------------------------------------

  /** Where the sidebar is looking: "Open files" is gone once the last one is closed. */
  const shownSpace = computed<Space>(() => (space.value === "files" && files.value.length === 0 ? "mycel" : space.value))
  const folder = computed(() => (shownSpace.value === "mycel" || shownSpace.value === "files" ? null : shownSpace.value))

  function remember(next: Space): void {
    Storage.setItem(SPACE_KEY, next).catch((error: unknown) => console.warn("couldn't remember the sidebar's place:", error))
  }

  let scans = 0
  /** The folder's projects, again (a slower, older scan never overwrites a newer one). */
  async function refreshProjects(): Promise<void> {
    const path = folder.value
    const n = ++scans
    if (path === null) {
      projects.value = []
      projectStatus.value = "idle"
      return
    }
    projectStatus.value = "loading"
    projectError.value = ""
    try {
      const found = await backend.scanFolder(path)
      if (n !== scans) return
      projects.value = found
      projectStatus.value = "ready"
    } catch (error) {
      if (n !== scans) return
      projects.value = []
      projectError.value = isNotNative(error) ? "Reading folders isn't available yet" : String(error)
      projectStatus.value = "error"
    }
  }

  function show(next: Space): void {
    space.value = next
    remember(next)
    void refreshProjects()
  }

  /** Picks a folder and shows it. */
  async function addFolder(): Promise<void> {
    const path = await attempt("add the folder", () => backend.pickFolder())
    if (!path) return
    await attempt("add the folder", () => backend.addLocalFolder(path))
    if (!folders.value.includes(path)) folders.value = [...folders.value, path]
    show(path)
  }

  async function removeFolder(path: string): Promise<void> {
    await attempt("remove the folder", () => backend.removeLocalFolder(path))
    folders.value = folders.value.filter((f) => f !== path)
    if (space.value === path) show("mycel")
  }

  /** Opens a project of the shown folder as an open file page. */
  async function openProject(project: FolderProject, side = false): Promise<void> {
    const opened = await attempt("open the project", () => backend.openFolderProject(project.path))
    if (opened) await openFile(opened.path, side)
  }

  async function revealProject(project: FolderProject): Promise<void> {
    await attempt("show it in the folder", () => backend.revealInFolder(project.path))
  }

  // ---- Workspaces ---------------------------------------------------------

  async function loadWorkspaces(): Promise<void> {
    try {
      workspaces.value = await backend.listWorkspaces()
      entry.value = await backend.currentWorkspace()
      settings.value = await backend.workspaceSettings()
      workspacesError.value = null
    } catch (error) {
      // One workspace in the app's data folder: no switcher entries until Rust lists them.
      if (isNotNative(error)) return
      workspacesError.value = `Couldn't read the workspaces: ${String(error)}`
      say(workspacesError.value, "log")
    }
  }

  /** Leaves for workspace `id`: the window's pages let go, the index is read again. */
  async function switchTo(id: string): Promise<void> {
    if (id === entry.value?.id) return show("mycel")
    await hooks.leaving?.()
    if (!(await ran("switch workspace", () => backend.switchWorkspace(id)))) return
    await loadWorkspaces()
    await loadExpanded()
    await refresh()
    show("mycel")
  }

  async function createWorkspace(name: string, look?: WorkspaceSettings): Promise<void> {
    const made = await attempt("make the workspace", () => backend.createWorkspace(name))
    if (!made) return
    await switchTo(made.id)
    if (look) await saveSettings(entry.value?.name ?? name, look)
  }

  /**
   * Joins workspace `id`, which another device syncs through `server`, as a new workspace named
   * `name` here, and leaves for it (Rust opens it). Throws what the join failed with, for the
   * dialog to say; the window's pages have let go by then.
   */
  async function joinWorkspace(server: string, id: string, name: string): Promise<void> {
    await hooks.leaving?.()
    await backend.joinWorkspace(server, id, name)
    await loadWorkspaces()
    await loadExpanded()
    await refresh()
    show("mycel")
  }

  /** Renames the open workspace and changes its settings. */
  async function saveSettings(name: string, next: WorkspaceSettings): Promise<void> {
    const open = entry.value
    if (!open) return
    if (name && name !== open.name) await attempt("rename the workspace", () => backend.renameWorkspace(open.id, name))
    if (next.editorLook !== settings.value.editorLook) await attempt("change the settings", () => backend.setWorkspaceSettings(next))
    await loadWorkspaces()
  }

  /** Deletes the open workspace: the next one opens first, then it goes. */
  async function deleteWorkspace(): Promise<void> {
    const doomed = entry.value
    const next = workspaces.value.find((w) => w.id !== doomed?.id)
    if (!doomed || !next) return
    const pagesIn = pages.value.filter((p) => p.kind === "page" && p.file === null).length
    if (hooks.confirmDeleteWorkspace && !(await hooks.confirmDeleteWorkspace(doomed.name, pagesIn))) return
    await switchTo(next.id)
    if (entry.value?.id !== next.id) return
    await attempt("delete the workspace", () => backend.deleteWorkspace(doomed.id))
    await loadWorkspaces()
  }

  // ---- Start --------------------------------------------------------------

  let stop: (() => void) | undefined
  /** Reads everything once and follows the index. */
  async function start(): Promise<void> {
    await loadWorkspaces()
    await loadExpanded()
    await refresh()
    stop?.()
    stop = backend.onPagesChanged(() => void refresh())
    try {
      const remembered = await Storage.getItem(SPACE_KEY)
      folders.value = await backend.localFolders()
      space.value = remembered && (remembered === "files" || folders.value.includes(remembered)) ? remembered : "mycel"
    } catch {
      space.value = "mycel"
    }
    await refreshProjects()
  }

  function dispose(): void {
    stop?.()
    stop = undefined
  }

  return {
    pages,
    workspaces,
    entry,
    settings,
    expanded,
    space: shownSpace,
    folders,
    folder,
    projects,
    projectStatus,
    projectError,
    message,
    readError,
    listed,
    renaming,
    dialog,
    rows,
    starred,
    recent,
    files,
    get,
    isWithin: (id: string | null, ancestor: string) => isWithin(pages.value, id, ancestor),
    say,
    start,
    dispose,
    refresh,
    toggle,
    reveal,
    addNode,
    rename,
    move,
    moveStep,
    drop,
    star,
    remove,
    openFile,
    showFile,
    closeFile,
    showInFolder,
    copyIntoWorkspace,
    renameFile,
    importDocument,
    importEntries,
    importPicked,
    importDropped,
    importFolder,
    addFromTemplate,
    show,
    addFolder,
    removeFolder,
    refreshProjects,
    openProject,
    revealProject,
    switchTo,
    createWorkspace,
    joinWorkspace,
    saveSettings,
    deleteWorkspace,
  }
}

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
