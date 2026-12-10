// Export to folder: a page as a Typst project in a folder the user picks,
// `<name>/main.typ` with the page's files beside it, as main's
// `useLocalFolders.exportProject`. Nothing is ever written over: writing
// `main.typ` claims the folder's name, and a taken one becomes "name 2".
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import * as project from "../native/project"

/** The folder calls an export makes: Rust's, or a test's. */
export type ExportFolderIo = Pick<typeof project, "pickFolder" | "writeNewInFolder">

/** The most names tried (`name`, `name 2`, …) before giving up. */
const TRIES = 100

/**
 * Asks for a folder and writes page `source` there as `<name>/main.typ`, with
 * its `files` beside it. Resolves the main file's path relative to the folder
 * picked (`Report/main.typ`), or `undefined` when cancelled.
 */
export async function exportToFolder(
  name: string,
  source: string,
  files: readonly { path: string; data: Uint8Array }[],
  io: ExportFolderIo = project,
): Promise<string | undefined> {
  const dir = await io.pickFolder()
  if (!dir) return undefined
  const main = new TextEncoder().encode(source)
  let folder: string | undefined
  for (let n = 1; n <= TRIES && folder === undefined; n++) {
    const candidate = n === 1 ? name : `${name} ${n}`
    if (await io.writeNewInFolder(dir, `${candidate}/main.typ`, main)) folder = candidate
  }
  if (folder === undefined) throw new Error(`there are ${TRIES} folders named ${name} already`)
  for (const file of files) await io.writeNewInFolder(dir, `${folder}/${file.path}`, file.data)
  return `${folder}/main.typ`
}
