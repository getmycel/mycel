// A page's files as the rail lists them (`usePageFiles.ts`' `PageFileEntry`
// of the web app); the pages lane fills them from `listPageFiles`.
import type { PickedBytes } from "../library/pick"
import { listPageFiles, removePageFile, writePageFile, type PageFile } from "../native/workspace"

/** One of the open page's files. */
export interface PageFileEntry {
  path: string
  /** An editable text file or stored bytes. */
  kind: "source" | "asset"
  /** Identifies the content for caches: the asset key, or `source:<path>` for a source. */
  key: string
}


/** The rail's rows for the files Rust lists (`main.typ` is the document itself, not a row). */
export function pageFileEntries(files: readonly PageFile[]): PageFileEntry[] {
  return files
    .filter((file) => file.path !== "main.typ")
    .map((file) => ({
      path: file.path,
      kind: file.kind,
      // The asset store is content-addressed by Rust; path and size stand for the content here.
      key: file.kind === "source" ? `source:${file.path}` : `asset:${file.path}:${file.size}`,
    }))
}

/** Page `id`'s files as rail rows; none without a page, or when the page can't say. */
export async function loadPageFiles(id: string | null): Promise<PageFileEntry[]> {
  if (id === null) return []
  try {
    return pageFileEntries(await listPageFiles(id))
  } catch (error) {
    console.warn("couldn't list the page's files:", error)
    return []
  }
}

/** `name`, or `name-2`, `name-3`… before its extension, when `taken` has it. */
export function uniquePath(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name
  const dot = name.lastIndexOf(".")
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""]
  for (let n = 2; ; n++) if (!taken.has(`${stem}-${n}${ext}`)) return `${stem}-${n}${ext}`
}

/**
 * Adds the picked files to page `id` under their own names (a taken name gets
 * a number); resolves the paths added, in order. A file Rust refuses rejects,
 * with the files before it already added.
 */
export async function addPageFiles(id: string, picked: readonly PickedBytes[], existing: readonly string[]): Promise<string[]> {
  const taken = new Set(["main.typ", ...existing])
  const added: string[] = []
  for (const file of picked) {
    const path = uniquePath(file.name, taken)
    await writePageFile(id, path, file.data)
    taken.add(path)
    added.push(path)
  }
  return added
}

/** Removes `paths` from page `id` (a package row's files all go). */
export async function removePageFiles(id: string, paths: readonly string[]): Promise<void> {
  for (const path of paths) await removePageFile(id, path)
}
