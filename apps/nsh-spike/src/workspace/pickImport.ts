// The Import menu's file dialog (`Picker.pickFiles`): the kind chosen offers
// its files (main's `IMPORT_ACCEPT`), and what is picked becomes import
// entries. A file too large to read comes as an entry that fails when read,
// so the import says which.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { Picker } from "nsh"
import { IMPORT_KINDS, MAX_IMPORT_BYTES, entryOf, type ImportEntry, type ImportKind } from "./importFiles"

/** Shows the file dialog for `kind` and reads the files picked; `[]` when the user cancels. */
export async function pickImportFiles(kind: ImportKind): Promise<ImportEntry[]> {
  const { label, extensions, multiple } = IMPORT_KINDS[kind]
  const picked = await Picker.pickFiles({ multiple, filters: [{ name: label, extensions: [...extensions] }], maxSize: MAX_IMPORT_BYTES })
  return Promise.all(
    picked.map(async (file): Promise<ImportEntry> => {
      if (file.status === "read" && file.file) return entryOf(file.name, new Uint8Array(await file.file.arrayBuffer()))
      return { path: file.name, size: file.size, read: () => Promise.reject(new Error(`${file.name} is too large to import`)) }
    }),
  )
}
