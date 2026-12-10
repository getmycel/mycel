// The block menu's Image item: the page's pictures to pick from (with "Upload
// new…"), or straight to the system's file dialog when the page has none; what is
// chosen becomes image blocks where the `/query` was.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { chain, deleteRange, insertContent, setTextSelection, type RichEditorSession } from "nsh/base"
import { isNotNative } from "../../native/not-native"
import type { SlashItem } from "../slash"
import { pickImage } from "./imagePicker"
import { pageImagePaths, pageImageUrls, pickImageFiles, storeImages } from "./pageImages"

/** What the item needs of the outside: the page, a way to say what went wrong. */
export interface ImageContext {
  pageId: () => string | null
  /** A sentence for the user (the file couldn't be stored). */
  report: (message: string) => void
}

/** Image blocks for `paths`, replacing `range`. */
export function insertImagePaths(editor: RichEditorSession, range: { from: number; to: number }, paths: readonly string[]): void {
  const blocks = paths.map((src) => ({ type: "image", attrs: { src, alt: null } }))
  editor.run(chain([setTextSelection(range.from), deleteRange(range), insertContent(blocks)]))
}

/** What the item reads and writes: the page's pictures and the file dialog (the facade's, unless a test gives its own). */
export interface ImagePorts {
  list(id: string): Promise<string[]>
  urls(id: string, paths: readonly string[]): Promise<{ path: string; url: string | undefined }[]>
  pick(): Promise<{ name: string; data: Uint8Array }[]>
  store(id: string, files: readonly { name: string; data: Uint8Array }[]): Promise<string[]>
}
const PORTS: ImagePorts = { list: pageImagePaths, urls: pageImageUrls, pick: pickImageFiles, store: storeImages }

/** Picks files, stores them with the page and resolves their paths (`[]` when nothing was stored). */
async function upload(id: string, context: ImageContext, ports: ImagePorts): Promise<string[]> {
  try {
    const files = await ports.pick()
    return files.length ? await ports.store(id, files) : []
  } catch (error) {
    context.report(isNotNative(error) ? "Adding images isn't available in this build yet." : `Couldn't add the image: ${error instanceof Error ? error.message : String(error)}`)
    return []
  }
}

/** The Image item (id `image`). */
export function imageItem(context: ImageContext, ports: ImagePorts = PORTS): SlashItem {
  return {
    id: "image",
    label: "Image",
    hint: "#image",
    keywords: "picture photo figure upload file",
    run: (editor, range) => {
      // The `/image` text goes at once, so the menu closes while the dialog is up.
      editor.run(chain([setTextSelection(range.from), deleteRange(range)]))
      const at = { from: range.from, to: range.from }
      void (async () => {
        const id = context.pageId()
        if (!id) return context.report("Images are kept with a page: open or make one first.")
        let existing: string[] = []
        try {
          existing = await ports.list(id)
        } catch {
          // Can't list the page's files: only uploading is left.
        }
        let paths: readonly string[] = []
        if (existing.length) {
          const pick = await pickImage(await ports.urls(id, existing))
          paths = pick === "upload" ? await upload(id, context, ports) : (pick ?? [])
        } else {
          paths = await upload(id, context, ports)
        }
        if (paths.length) insertImagePaths(editor, at, paths)
      })()
    },
  }
}
