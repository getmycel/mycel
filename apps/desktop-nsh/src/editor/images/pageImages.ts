// A page's images: which of its files are pictures, where a new one is stored
// (`assets/<name>`, never over another file), and reading and storing them
// through the page-file facade. Plain .ts: the `vue` alias is only for .vue files.
import { Picker } from "nsh"
import { listPageFiles, readPageFile, writePageFile } from "../../native/workspace"

/** The image file types Typst reads. */
export const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg)$/i
const IMAGE_TYPES: Record<string, string> = { svg: "image/svg+xml", jpg: "image/jpeg", jpeg: "image/jpeg" }
/** The most an image may weigh when picked. */
const MAX_IMAGE_BYTES = 32 * 1024 * 1024

/** The paths of the picture files among `paths`, in order. */
export const imagePaths = (paths: readonly string[]): string[] => paths.filter((path) => IMAGE_FILE.test(path))

/** `assets/<name>`, with `-2`, `-3`… before the extension when that path is taken. */
export function freeAssetPath(name: string, taken: ReadonlySet<string>): string {
  const clean = name.replace(/^.*[\\/]/, "").replace(/[^\p{L}\p{N}._ -]/gu, "_") || "image"
  const dot = clean.lastIndexOf(".")
  const [stem, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ""]
  let path = `assets/${stem}${ext}`
  for (let i = 2; taken.has(path); i++) path = `assets/${stem}-${i}${ext}`
  return path
}

/** A `data:` URL showing `bytes` as the image `path` names (what `Image` and `Thumbnail` take). */
export function imageDataUrl(path: string, bytes: Uint8Array): string {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase()
  return `data:${IMAGE_TYPES[ext] ?? `image/${ext}`};base64,${Buffer.from(bytes).toString("base64")}`
}

/** The picture files page `id` has. */
export async function pageImagePaths(id: string): Promise<string[]> {
  return imagePaths((await listPageFiles(id)).map((file) => file.path))
}

/** The pictures of page `id` as thumbnails to show: path and a `data:` URL (`undefined` when unreadable). */
export async function pageImageUrls(id: string, paths: readonly string[]): Promise<{ path: string; url: string | undefined }[]> {
  return Promise.all(
    paths.map(async (path) => {
      try {
        const bytes = await readPageFile(id, path)
        return { path, url: bytes ? imageDataUrl(path, bytes) : undefined }
      } catch {
        return { path, url: undefined }
      }
    }),
  )
}

/** Stores `files` in page `id` under `assets/`; resolves the paths they got. */
export async function storeImages(id: string, files: readonly { name: string; data: Uint8Array }[]): Promise<string[]> {
  const taken = new Set((await listPageFiles(id)).map((file) => file.path))
  const paths: string[] = []
  for (const file of files) {
    const path = freeAssetPath(file.name, taken)
    await writePageFile(id, path, file.data)
    taken.add(path)
    paths.push(path)
  }
  return paths
}

/** The system's file dialog for pictures: the files picked, read into bytes (`[]` when cancelled). */
export async function pickImageFiles(): Promise<{ name: string; data: Uint8Array }[]> {
  const picked = await Picker.pickFiles({
    multiple: true,
    filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg"] }],
    maxSize: MAX_IMAGE_BYTES,
  })
  const out: { name: string; data: Uint8Array }[] = []
  for (const file of picked) {
    if (!file.file) throw new Error(`${file.name} is larger than ${MAX_IMAGE_BYTES / (1024 * 1024)} MB`)
    out.push({ name: file.name, data: new Uint8Array(await file.file.arrayBuffer()) })
  }
  return out
}
