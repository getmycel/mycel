// The workspace's pages as the editor's links see them: a list kept current
// (read once, again when the index changes), and the window's way to open one.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { shallowRef } from "nsh-vue"
import { listPages, onPagesChanged, ancestorsOf, type PageMeta } from "../../native/workspace"
import type { LinkablePage } from "./pageLinks"

const all = shallowRef<readonly PageMeta[]>([])
let started = false

async function reload(): Promise<void> {
  try {
    all.value = await listPages()
  } catch (error) {
    console.warn("couldn't read the pages for links:", error)
  }
}

/** The workspace's pages (reactive); the first call starts following the index. */
export function workspacePages(): readonly PageMeta[] {
  if (!started) {
    started = true
    void reload()
    onPagesChanged(() => void reload())
  }
  return all.value
}

/** The pages a link can point at: real pages (not folders or open files), with where each is. */
export function linkablePages(): LinkablePage[] {
  const pages = workspacePages()
  return pages
    .filter((p) => p.kind === "page" && p.file === null)
    .map((p) => ({ id: p.id, title: p.title, location: ancestorsOf(pages, p.id).map((a) => a.title || "Untitled").join(" / ") || undefined }))
}

/** The title of page `id` now (reactive); `undefined` when it is gone. */
export function pageTitle(id: string): string | undefined {
  const found = workspacePages().find((p) => p.id === id && p.kind === "page")
  return found ? found.title || "Untitled" : undefined
}

/** Whether the pages are known yet (before that, no link is called missing). */
export function pagesKnown(): boolean {
  return started && all.value.length > 0
}

let open: (id: string) => void = () => undefined

/** Gives the editors the window's way to open a page (the workspace's). */
export function setPageOpener(opener: (id: string) => void): void {
  open = opener
}

/** Opens page `id` in the window. */
export function openLinkedPage(id: string): void {
  open(id)
}
