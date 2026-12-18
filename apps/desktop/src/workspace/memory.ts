// A workspace kept in memory behind `WorkspaceBackend`: what the headless
// tests (and any run without the database) use in place of Rust. It follows
// the rules the store has: fractional order, a title that stops following the
// document once renamed, moves refused into the page itself, deleting takes
// the subtree with it.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { FolderProject } from "../native/project"
import type { ConvertedDocument, DroppedFile, Opened } from "../native/files"
import type { PageMeta, WorkspaceEntry, WorkspaceSettings } from "../native/workspace"
import { NotNative } from "../native/not-native"
import { isWithin, nameOf } from "./tree"
import type { WorkspaceBackend } from "./backend"

export interface MemoryOptions {
  pages?: readonly Partial<PageMeta>[]
  /** The pages a joined workspace brings (`joinWorkspace`), and why a join fails, if it does. */
  joined?: readonly Partial<PageMeta>[]
  joinError?: string
  workspaces?: readonly WorkspaceEntry[]
  /** Folders added to the sidebar (their paths). */
  folders?: readonly string[]
  /** What `scanFolder` finds, by folder path. */
  projects?: Readonly<Record<string, readonly FolderProject[]>>
  /** The folder the dialog picks next. */
  picks?: string[]
  /** What the import dialog reads next (`null`: cancelled). */
  imports?: (ConvertedDocument | null)[]
  /** What a drop of each path reads (`readDroppedFiles`); without it, dropping isn't native yet. */
  dropped?: Readonly<Record<string, readonly DroppedFile[]>>
  /** A folder project's main file (by path): its text and the files beside it it refers to, by path relative to it. */
  projectFiles?: Readonly<Record<string, { source: string; files: Readonly<Record<string, Uint8Array>> }>>
  /** Converts a `.docx` or Markdown document; without it, converting isn't native yet. */
  convert?: (name: string, bytes: Uint8Array, present?: readonly string[]) => Promise<ConvertedDocument>
}

/** What a memory backend remembers of what the UI asked, for a test to read. */
export interface MemoryLog {
  revealed: string[]
  closed: string[]
  copied: string[]
  /** The titles of imported pages. */
  imported: string[]
  /** The imported pages: their title, Typst and the paths of their files. */
  importedPages: { title: string; source: string; files: string[] }[]
  switched: string[]
  /** Each join: `server workspace name`. */
  joins: string[]
  settings: WorkspaceSettings[]
}

export type MemoryBackend = WorkspaceBackend & {
  /** The index as it is now. */
  pages(): readonly PageMeta[]
  log: MemoryLog
  /** Another app's edit: the index changes and listeners hear it. */
  edit(change: (pages: PageMeta[]) => PageMeta[]): void
}

let counter = 0

function page(partial: Partial<PageMeta>): PageMeta {
  counter++
  return {
    id: partial.id ?? `p${counter}`,
    kind: "page",
    parentId: null,
    order: counter,
    starred: false,
    title: "Untitled",
    file: null,
    updatedAt: 1_000 + counter,
    ...partial,
  }
}

export function memoryBackend(options: MemoryOptions = {}): MemoryBackend {
  let index: PageMeta[] = (options.pages ?? []).map(page)
  const listeners = new Set<() => void>()
  let workspaces: WorkspaceEntry[] = [...(options.workspaces ?? [{ id: "w1", name: "Mycel", createdAt: 1 }])]
  let current = workspaces[0]!.id
  let settings: WorkspaceSettings = { editorLook: "template" }
  let folders = [...(options.folders ?? [])]
  const picks = [...(options.picks ?? [])]
  const imports = [...(options.imports ?? [])]
  const log: MemoryLog = { revealed: [], closed: [], copied: [], imported: [], importedPages: [], switched: [], joins: [], settings: [] }
  const changed = () => listeners.forEach((l) => l())
  const set = (next: PageMeta[]) => {
    index = next
    changed()
  }
  const find = (id: string) => index.find((p) => p.id === id)
  const lastOrder = (parentId: string | null) => Math.max(0, ...index.filter((p) => p.parentId === parentId && p.file === null).map((p) => p.order))

  return {
    log,
    pages: () => index,
    edit: (change) => set(change(index.map((p) => ({ ...p })))),

    async listWorkspaces() {
      return [...workspaces]
    },
    async currentWorkspace() {
      return workspaces.find((w) => w.id === current)!
    },
    async createWorkspace(name) {
      const entry: WorkspaceEntry = { id: `w${workspaces.length + 1}`, name, createdAt: Date.now() }
      workspaces = [...workspaces, entry]
      return entry
    },
    async renameWorkspace(id, name) {
      workspaces = workspaces.map((w) => (w.id === id ? { ...w, name } : w))
    },
    async switchWorkspace(id) {
      log.switched.push(id)
      current = id
      // Each workspace has pages of its own: a fresh index.
      set([])
    },
    async joinWorkspace(server, workspace, name) {
      log.joins.push(`${server} ${workspace} ${name}`)
      if (options.joinError) throw new Error(options.joinError)
      const entry: WorkspaceEntry = { id: `w${workspaces.length + 1}`, name, createdAt: Date.now() }
      workspaces = [...workspaces, entry]
      current = entry.id
      set((options.joined ?? []).map(page))
    },
    async deleteWorkspace(id) {
      if (id === current || workspaces.length < 2) throw new Error("that workspace can't be deleted")
      workspaces = workspaces.filter((w) => w.id !== id)
    },
    async workspaceSettings() {
      return settings
    },
    async setWorkspaceSettings(next) {
      settings = next
      log.settings.push(next)
    },

    async listPages() {
      return index.map((p) => ({ ...p }))
    },
    async createPage(title = "Untitled", opts = {}) {
      const parentId = opts.parentId ?? null
      const created = page({ title, parentId, kind: opts.kind ?? "page", order: lastOrder(parentId) + 1 })
      set([...index, created])
      return created.id
    },
    async renamePage(id, title) {
      set(index.map((p) => (p.id === id ? { ...p, title, titleSource: "manual" } : p)))
    },
    async followContent(id, autoTitle) {
      set(index.map((p) => (p.id === id ? { ...p, titleSource: "auto", title: autoTitle ?? "Untitled" } : p)))
    },
    async movePage(id, parentId, beforeId) {
      if (parentId !== null && isWithin(index, parentId, id)) return false
      const siblings = index.filter((p) => p.parentId === parentId && p.file === null && p.id !== id).sort((a, b) => a.order - b.order)
      const at = beforeId === undefined ? -1 : siblings.findIndex((p) => p.id === beforeId)
      const order =
        at < 0
          ? (siblings.at(-1)?.order ?? 0) + 1
          : at === 0
            ? siblings[0]!.order - 1
            : (siblings[at - 1]!.order + siblings[at]!.order) / 2
      set(index.map((p) => (p.id === id ? { ...p, parentId, order } : p)))
      return true
    },
    async setStarred(id, starred) {
      set(index.map((p) => (p.id === id ? { ...p, starred } : p)))
    },
    async deletePage(id) {
      set(index.filter((p) => !isWithin(index, p.id, id)))
    },
    onPagesChanged(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    async linkPage(path) {
      const existing = index.find((p) => p.file === path)
      if (existing) return existing.id
      const created = page({ title: nameOf(path).replace(/\.[^.]+$/, ""), file: path })
      set([...index, created])
      return created.id
    },
    async closeFile(path) {
      log.closed.push(path)
    },
    async revealInFolder(path) {
      log.revealed.push(path)
    },
    async copyIntoWorkspace(path) {
      log.copied.push(path)
      const created = page({ title: `${nameOf(path).replace(/\.[^.]+$/, "")}` })
      set([...index, created])
      return created.id
    },
    async renameFile(path, name) {
      const to = `${path.slice(0, path.lastIndexOf("/") + 1)}${name}`
      if (path.slice(path.lastIndexOf(".")) !== name.slice(name.lastIndexOf("."))) throw new Error(`“${name}” isn't a name for this file`)
      set(index.map((p) => (p.file === path ? { ...p, file: to } : p)))
      return to
    },
    async importDialog() {
      return imports.shift() ?? null
    },
    async importPage(title, source, files) {
      log.imported.push(title)
      log.importedPages.push({ title, source, files: files.map((f) => f.path) })
      const created = page({ title, order: lastOrder(null) + 1 })
      set([...index, created])
      return created.id
    },
    async openRecent(path): Promise<Opened> {
      return { path, title: nameOf(path), source: "", files: [] } as unknown as Opened
    },
    async checkFile() {
      return "same"
    },

    async localFolders() {
      return [...folders]
    },
    async addLocalFolder(path) {
      if (!folders.includes(path)) folders = [...folders, path]
    },
    async removeLocalFolder(path) {
      folders = folders.filter((f) => f !== path)
    },
    async pickFolder() {
      return picks.shift() ?? null
    },
    async scanFolder(path) {
      const found = options.projects?.[path]
      if (!found) throw new NotNative("project.scanFolder")
      return [...found]
    },
    async openFolderProject(path): Promise<Opened> {
      const project = options.projectFiles?.[path]
      return { path, title: nameOf(path), source: project?.source ?? "", files: Object.keys(project?.files ?? {}) } as unknown as Opened
    },
    async readProjectFile(path, rel) {
      const data = options.projectFiles?.[path]?.files[rel]
      if (!data) throw new Error(`${rel}: no such file`)
      return data
    },
    async readDroppedFiles(paths) {
      if (!options.dropped) throw new NotNative("files.readDroppedFiles")
      return paths.flatMap((path) => options.dropped?.[path] ?? [])
    },
    async convertDocument(name, bytes, present) {
      if (!options.convert) throw new NotNative("files.convertDocument")
      return options.convert(name, bytes, present)
    },
  }
}
