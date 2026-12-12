// Open files as pages: which one has unsaved changes, and saving it back to
// its file. An open file is a workspace page linked to its path; its edits go
// into the page as for any page, and Save writes the page's Typst to the file.
// Only the page the window shows has a known state.
//
// When the file changed on disk since Mycel read or wrote it (found when the
// page shows, while it shows, or by a save that was refused), a notice offers
// both ways out, as main's "File changed on disk" question does: load theirs
// (the page takes the file's content, dropping its edits) or keep mine (the
// page is written over the file). A deleted file is only announced: saving
// writes it again.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { computed, ref, watch } from "nsh-vue"
import type { Notice } from "../files/document"
import * as files from "../native/files"
import * as project from "../native/project"
import * as workspace from "../native/workspace"
import { PAGE_ENGINE, type PagesState } from "../pages/pages"
import { confirmOverwrite, confirmSaveAsFile } from "./confirm"
import type { WorkspaceStore } from "./store"
import { nameOf } from "./tree"

/** The file calls open file pages use: Rust's, or a test's. */
export type LinkedIo = Pick<typeof files, "checkFile" | "linkOf" | "reloadLinked" | "saveFile" | "watchFile">

/** How a `.typ` file page's other files (a folder project's chapters, images) are written next to it: Rust's, or a test's. */
export interface ProjectIo {
  /** Page `id`'s files with their bytes. */
  pageFiles(id: string): Promise<{ path: string; data: Uint8Array }[]>
  saveProjectFile: typeof project.saveProjectFile
  /** Whether to overwrite `names`, changed on disk since Mycel last read or wrote them. */
  confirmOverwrite(names: readonly string[]): Promise<boolean>
}

const nativeProject: ProjectIo = {
  async pageFiles(id) {
    const listed = await workspace.listPageFiles(id)
    const read = await Promise.all(listed.map(async ({ path }) => ({ path, data: await workspace.readPageFile(id, path) })))
    return read.filter((file): file is { path: string; data: Uint8Array } => file.data !== null)
  },
  saveProjectFile: project.saveProjectFile,
  confirmOverwrite,
}

export function useLinkedFiles(
  pages: Pick<PagesState, "page" | "source" | "flush" | "open">,
  store: Pick<WorkspaceStore, "get" | "say" | "refresh" | "showFile">,
  io: LinkedIo = files,
  projectIo: ProjectIo = nativeProject,
) {
  const { checkFile, linkOf, reloadLinked, saveFile, watchFile } = io

  /**
   * Writes page `id`'s other files next to its `.typ` file `file` (a `.mycel`
   * carries them); one changed on disk since Mycel last read or wrote it is
   * overwritten only when the user agrees. Whether every file was written.
   */
  async function writeFiles(id: string, file: string): Promise<boolean> {
    try {
      const changed: { path: string; data: Uint8Array }[] = []
      for (const f of await projectIo.pageFiles(id)) {
        if ((await projectIo.saveProjectFile(file, f.path, f.data)) === "changed") changed.push(f)
      }
      if (changed.length === 0) return true
      const names = changed.map((f) => f.path)
      if (!(await projectIo.confirmOverwrite(names))) {
        store.say(`Saved ${nameOf(file)}, but not ${names.join(", ")}: changed on disk`)
        return false
      }
      for (const f of changed) await projectIo.saveProjectFile(file, f.path, f.data, true)
      return true
    } catch (error) {
      store.say(`Saved ${nameOf(file)}, but couldn't write its other files: ${String(error)}`)
      return false
    }
  }
  /** The Typst each open file page had as last read from or written to its file. */
  const saved = ref<Record<string, string>>({})
  /** What the shown file page's file has done on disk, `null` when nothing. */
  const notice = ref<Notice | null>(null)

  /** The shown page's id, when it is an open file's page. */
  const shownFile = () => {
    const id = pages.page.value?.id ?? null
    return id !== null && store.get(id)?.file ? id : null
  }
  const fileOf = (id: string | null) => (id === null ? undefined : store.get(id)?.file ?? undefined)

  // The first time a file's page shows, its link says what the file holds (edits
  // left unsaved before a restart stay unsaved); without one, what it shows.
  // Every time one shows, its file is checked and watched while it shows.
  let unwatch: (() => void) | undefined
  watch(
    () => pages.page.value?.id ?? null,
    async (id) => {
      unwatch?.()
      unwatch = undefined
      notice.value = null
      const file = fileOf(id)
      if (id === null || !file) return
      unwatch = watchFile(file, (state) => {
        if (pages.page.value?.id === id) notice.value = state === "missing" ? { kind: "missing" } : { kind: "changed", saving: false }
      })
      if (saved.value[id] === undefined) {
        const link = await linkOf(id).catch(() => null)
        if (saved.value[id] === undefined) saved.value = { ...saved.value, [id]: link?.saved ?? pages.source.value }
      }
      const state = await checkFile(file).catch(() => "same" as const)
      if (pages.page.value?.id !== id || notice.value) return
      if (state === "changed") notice.value = { kind: "changed", saving: false }
      else if (state === "missing") notice.value = { kind: "missing" }
    },
    { immediate: true },
  )

  /** Whether open file page `id` differs from its file. */
  const dirty = (id: string): boolean => {
    const base = saved.value[id]
    return pages.page.value?.id === id && base !== undefined && pages.source.value !== base
  }

  /** Writes page `id` to its file (`force` over a file changed on disk); says why when it can't. */
  async function save(id: string, force = false): Promise<boolean> {
    const file = store.get(id)?.file
    if (!file || pages.page.value?.id !== id) return false
    pages.flush()
    const text = pages.source.value
    try {
      if ((await saveFile(file, text, force, PAGE_ENGINE)) === "changed") {
        notice.value = { kind: "changed", saving: true }
        return false
      }
    } catch (error) {
      store.say(`Couldn't save ${nameOf(file)}: ${String(error)}`)
      return false
    }
    saved.value = { ...saved.value, [id]: text }
    notice.value = null
    // A .mycel file holds the page's files; a .typ has them written next to it.
    if (file.toLowerCase().endsWith(".mycel") || (await writeFiles(id, file))) store.say(`Saved ${nameOf(file)}`)
    return true
  }

  /** Load theirs: the shown file page takes its file's content as it is on disk now. */
  async function reload(): Promise<void> {
    const id = shownFile()
    const file = fileOf(id)
    if (id === null || !file) return
    // An edit still waiting would otherwise be written over what is loaded.
    pages.flush()
    try {
      await reloadLinked(id)
    } catch (error) {
      notice.value = { kind: "error", message: `Couldn't load ${nameOf(file)}: ${String(error)}` }
      return
    }
    const { [id]: _, ...rest } = saved.value
    saved.value = rest
    notice.value = null
    // Opened again: the editor's copy is stale, and edits wait for the check.
    await pages.open(id)
    store.say(`Loaded ${nameOf(file)} from disk`)
  }

  /** What `FileNotice` shows for the shown file page, with its two ways out. */
  const notices = {
    title: computed(() => nameOf(fileOf(shownFile()) ?? "")),
    path: computed(() => fileOf(shownFile()) ?? null),
    notice,
    reload,
    /** Keep mine: the page is written over its file. */
    save: async (force = false) => {
      const id = shownFile()
      if (id !== null) await save(id, force)
    },
    dismiss: () => (notice.value = null),
  }

  /**
   * Save As for shown page `id` (main's `saveAs`): asks where, writes it there
   * (a `.mycel` file with the page's files, a `.typ` with them beside it) and
   * links the page to that file. A workspace page leaves the workspace for
   * "Open files" once the user agrees; an open file's page moves to the new file.
   */
  async function saveAs(id: string): Promise<boolean> {
    const meta = store.get(id)
    if (!meta || pages.page.value?.id !== id) return false
    if (meta.file === null && !(await confirmSaveAsFile(meta.title || "Untitled"))) return false
    pages.flush()
    const text = pages.source.value
    try {
      const opened = await files.saveFileAs(text, meta.title || "Untitled", meta.file, PAGE_ENGINE)
      if (!opened) return false
      await files.linkOpened(id, opened.path, text)
      saved.value = { ...saved.value, [id]: text }
      notice.value = null
      await store.refresh()
      store.showFile(opened.path)
      // The files beside a .typ go through the same check as a save (main's
      // `write`): one already there and different is replaced only when the
      // user agrees, and the ones written are known as written.
      if (opened.path.toLowerCase().endsWith(".mycel") || (await writeFiles(id, opened.path))) {
        store.say(`Saved ${nameOf(opened.path)}`)
      }
      return true
    } catch (error) {
      store.say(`Couldn't save: ${String(error)}`)
      return false
    }
  }

  return { dirty, save, saveAs, notice, reload, notices }
}

/** Page `id`'s files with their bytes, from Rust. */
export const pageFilesOf = (id: string) => nativeProject.pageFiles(id)
