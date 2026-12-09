// A page's files as the rail lists them (`usePageFiles.ts`' `PageFileEntry`
// of the web app); the pages lane fills them from `listPageFiles`.
import { listPageFiles, type PageFile } from "../native/workspace"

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
