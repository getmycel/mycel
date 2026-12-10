// Images in the editor (main's `image.ts`): an image block's `src` is a Typst
// path relative to the document (`assets/photo.png`), which NSH can't load, so
// the block's view asks for it as a `data:` URL read from the page's files.
// Image files pasted or dropped on the editor are stored with the page (under
// `assets/`, never over another file) and go in as image blocks: pasted at the
// selection, dropped after the block under the pointer.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichEditorSession } from "nsh/base"
import { readPageFile } from "../../native/workspace"
import { topBlockAt } from "../blocks"
import { replaceStep } from "../typing"
import { IMAGE_FILE, imageDataUrl, storeImages } from "./pageImages"

/** `src` values NSH's `Image` loads as they are. */
const LOADABLE = /^(?:https?:|data:)/i

/** A file handed to the editor, read. */
export interface GivenFile {
  name: string
  /** Its MIME type, empty when unknown. */
  mime: string
  data: Uint8Array
}

/** The pictures among `files`, by MIME type or, without one, by extension. */
export function imageFilesOf<T extends GivenFile>(files: readonly T[]): T[] {
  return files.filter((file) => (file.mime ? file.mime.startsWith("image/") : IMAGE_FILE.test(file.name)))
}

/** What showing and storing images reads and writes (the page-file facade's, unless a test gives its own). */
export interface ImageFilePorts {
  read(id: string, path: string): Promise<Uint8Array | null>
  store(id: string, files: readonly { name: string; data: Uint8Array }[]): Promise<string[]>
}
const PORTS: ImageFilePorts = { read: readPageFile, store: storeImages }

/**
 * Turns an image's `src` into a URL to show: a web or `data:` URL as it is,
 * a path as the page's file of that name; `undefined` when there is none
 * (no page, no such file, or it can't be read).
 */
export function imageResolver(pageId: () => string | null, ports: ImageFilePorts = PORTS): (src: string) => Promise<string | undefined> {
  return async (src) => {
    const path = src.trim()
    if (!path) return undefined
    if (LOADABLE.test(path)) return path
    const id = pageId()
    if (!id) return undefined
    try {
      const bytes = await ports.read(id, path.replace(/^\.?\//, ""))
      return bytes ? imageDataUrl(path, bytes) : undefined
    } catch {
      return undefined
    }
  }
}

/** Where dropped images go: after the top-level block at `pos`, or at the end. */
export function dropPosition(editor: RichEditorSession, pos: number | null): number {
  const doc = editor.getJSON()
  const block = topBlockAt(doc, pos ?? Number.MAX_SAFE_INTEGER)
  return block?.to ?? 0
}

/**
 * Stores the pictures among `files` with page `id` and inserts an image block
 * for each: at document position `at` (between blocks), else over the
 * selection. Resolves the paths they got (`[]` when there were none).
 */
export async function addImageFiles(
  editor: RichEditorSession,
  id: string,
  files: readonly GivenFile[],
  at: number | null,
  ports: ImageFilePorts = PORTS,
): Promise<string[]> {
  const images = imageFilesOf(files)
  if (!images.length) return []
  const paths = await ports.store(id, images)
  const blocks = paths.map((src) => ({ type: "image", attrs: { src, alt: null } }))
  if (!blocks.length) return paths
  if (at === null) editor.insertContent(blocks, "json")
  else editor.dispatch({ steps: [replaceStep(at, at, blocks)] })
  return paths
}
