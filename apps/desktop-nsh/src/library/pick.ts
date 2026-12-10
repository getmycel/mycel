// Picking files for the Library with the system's dialog (`Picker.pickFiles`),
// and reading what was picked into bytes the facade takes.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { Picker } from "nsh"

/** A picked file's name and bytes. */
export interface PickedBytes {
  name: string
  data: Uint8Array
}

/** The most a library file may weigh: a font or a package of fonts and images stays well under it. */
export const MAX_PICK_BYTES = 64 * 1024 * 1024

/**
 * Shows the file dialog for `extensions` (without dots) and reads the files
 * picked; `[]` when the user cancels. A file too large to read rejects with its
 * name, so the panel can say which.
 */
export async function pickFiles(label: string, extensions: readonly string[], multiple = false): Promise<PickedBytes[]> {
  const picked = await Picker.pickFiles({ multiple, filters: extensions.length ? [{ name: label, extensions: [...extensions] }] : [], maxSize: MAX_PICK_BYTES })
  const out: PickedBytes[] = []
  for (const file of picked) {
    if (!file.file) throw new Error(`${file.name} is larger than ${MAX_PICK_BYTES / (1024 * 1024)} MB`)
    out.push({ name: file.name, data: new Uint8Array(await file.file.arrayBuffer()) })
  }
  return out
}
