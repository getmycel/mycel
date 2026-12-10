// A page's bibliography files (`.bib`): read for the citations `@key` points
// at, appended to when a source is added. Through the page-file facade, which
// is a `NotNative` stub until Rust has it: reading then finds nothing (and says
// so), writing rejects with the stub's error for the dialog to word.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { isNotNative } from "../../native/not-native"
import { listPageFiles, readPageFile, writePageFile } from "../../native/workspace"
import { parseBibtex, type ReferenceTarget } from "./bibtex"

const isBib = (path: string) => path.toLowerCase().endsWith(".bib")

/** The citations in page `id`'s `.bib` files. `known` is false when the page's files can't be read (yet): then no key is called unknown. */
export async function readCitations(id: string): Promise<{ citations: ReferenceTarget[]; known: boolean }> {
  try {
    const decoder = new TextDecoder()
    const files = (await listPageFiles(id)).filter((file) => isBib(file.path))
    const parsed = await Promise.all(
      files.map(async (file) => {
        const data = await readPageFile(id, file.path)
        return data ? parseBibtex(decoder.decode(data)) : []
      }),
    )
    return { citations: parsed.flat(), known: true }
  } catch (error) {
    if (!isNotNative(error)) console.warn("couldn't read the bibliography:", error)
    return { citations: [], known: false }
  }
}

/** The `.bib` file new sources go to: the one the document's bibliography names, else the page's own, else a new `refs.bib`. */
export async function bibFileFor(id: string, named: readonly string[] | undefined): Promise<string> {
  const fromDocument = named?.find(isBib)
  if (fromDocument) return fromDocument
  try {
    return (await listPageFiles(id)).map((file) => file.path).find(isBib) ?? "refs.bib"
  } catch {
    return "refs.bib"
  }
}

/** Appends `text` (BibTeX entries) to file `path` of page `id`, a blank line after what is there. */
export async function appendBibtex(id: string, path: string, text: string): Promise<void> {
  const old = await readPageFile(id, path)
  const before = old ? new TextDecoder().decode(old).replace(/\s+$/, "") : ""
  const next = (before ? `${before}\n\n` : "") + text.trim() + "\n"
  await writePageFile(id, path, new TextEncoder().encode(next))
}
