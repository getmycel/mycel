// Importing files as a new page: what was picked, dropped or found in a
// folder becomes entries, zips (and `.mycel` files) are unpacked, a lone
// `.docx` or Markdown file is converted, and the plan picks the main document
// and the files beside it (main's `projectFiles.ts` `expandZips` and
// `planImport`, `convertImports.ts`, and `useDocumentSession.ts`'s
// `importEntries`). Pure helpers; the workspace store makes the page.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { ConvertedDocument } from "../native/files"
import { unzip } from "./unzip"

/** Files bigger than this aren't kept with a page (a stray video in a folder). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024
/** An import stops unpacking a zip beyond this many bytes in all (zip bombs). */
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024

/** Folders that are never project files. */
const SKIPPED_DIRS = new Set([".git", "node_modules", ".DS_Store", "__MACOSX"])
/** The manifest at the top of a `.mycel` file. */
const BUNDLE_MANIFEST = "mycel.json"
/** A `.mycel` file's own folder: Mycel's data about the file, not the document's files. */
const BUNDLE_OWN_DIR = ".mycel/"

/**
 * One file to import, from a pick, a folder, a zip or a drop. `path` is
 * relative to what was imported, with `/` separators; a folder's files start
 * with the folder's name (`thesis/main.typ`).
 */
export interface ImportEntry {
  path: string
  size: number
  read(): Promise<Uint8Array>
}

/** A page made from an import: what `workspace.importPage` takes, and what to say. */
export interface ImportedPage {
  title: string
  source: string
  files: { path: string; data: Uint8Array }[]
  /** Files left out: outside the main file's folder, hidden, or too big. */
  skipped: number
  /** What a conversion left out, for the user. */
  notes: string[]
}

/** The converter of a `.docx` or Markdown document (`files.convertDocument`). */
export type Convert = (name: string, bytes: Uint8Array, present?: readonly string[]) => Promise<ConvertedDocument>

/** An import that can't go on, with what to tell the user. */
export class ImportError extends Error {}

/** An entry whose bytes are already here. */
export function entryOf(path: string, data: Uint8Array): ImportEntry {
  return { path, size: data.byteLength, read: async () => data }
}

/** A path a page's file may have: relative, `/` between parts, no empty, `.` or `..` part (the store's `isProjectPath`). */
export function isProjectPath(path: string): boolean {
  if (!path || path.startsWith("/") || path.includes("\\")) return false
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..")
}

const depth = (path: string) => path.split("/").length
const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1)
const stem = (name: string) => {
  const dot = name.lastIndexOf(".")
  return dot > 0 ? name.slice(0, dot) : name
}
const skippedDir = (path: string) => path.split("/").some((part) => SKIPPED_DIRS.has(part))

/**
 * Unpacks `.zip` and `.mycel` entries into their files. A zip whose files
 * don't all sit in one top folder gets its own name as that folder, so the
 * page is named after the zip either way. Entries past the size limits are
 * left out; a `.mycel` file's manifest and own folder aren't the page's files.
 */
export async function expandZips(entries: readonly ImportEntry[]): Promise<ImportEntry[]> {
  const out: ImportEntry[] = []
  let total = 0
  for (const entry of entries) {
    const lower = entry.path.toLowerCase()
    const bundle = lower.endsWith(".mycel")
    if (!bundle && !lower.endsWith(".zip")) {
      out.push(entry)
      continue
    }
    let unpacked = unzip(await entry.read(), ({ name, size }) => {
      if (skippedDir(name) || size > MAX_FILE_BYTES) return false
      total += size
      return total <= MAX_IMPORT_BYTES
    })
    if (bundle) unpacked = unpacked.filter(({ name }) => name !== BUNDLE_MANIFEST && !name.startsWith(BUNDLE_OWN_DIR))
    const tops = new Set(unpacked.map(({ name }) => (name.includes("/") ? name.slice(0, name.indexOf("/")) : "")))
    const prefix = tops.size === 1 && !tops.has("") ? "" : `${stem(basename(entry.path))}/`
    for (const { name, data } of unpacked) out.push(entryOf(`${prefix}${name}`, data))
  }
  return out
}

/** What a conversion gave: the entries with the document replaced by its Typst, and its notes. */
export interface ConvertedImport {
  entries: ImportEntry[]
  notes: string[]
  /** The converted document's path: the page to import (a `.docx` also brings a `template.typ`). */
  main?: string
}

const CONVERTIBLE = [".docx", ".md", ".markdown"]
const canConvert = (path: string) => CONVERTIBLE.some((ext) => path.toLowerCase().endsWith(ext))

/**
 * Converts the document among `entries` when there is no `.typ` file: a Typst
 * project's `README.md` stays a plain file. With several documents, the
 * shallowest (then first by name) is converted and the rest stay files.
 */
export async function convertImports(entries: readonly ImportEntry[], convert: Convert): Promise<ConvertedImport> {
  if (entries.some(({ path }) => path.toLowerCase().endsWith(".typ"))) return { entries: [...entries], notes: [] }
  const document = entries.filter(({ path }) => canConvert(path)).sort((a, b) => depth(a.path) - depth(b.path) || a.path.localeCompare(b.path))[0]
  if (!document) return { entries: [...entries], notes: [] }

  const dir = document.path.slice(0, document.path.lastIndexOf("/") + 1)
  // What came with the document, as paths relative to it: a Markdown image
  // outside this list (a file picked alone) becomes its alt text.
  const present = entries.filter((e) => e !== document && e.path.startsWith(dir)).map((e) => e.path.slice(dir.length))
  const converted = await convert(basename(document.path), await document.read(), present)
  const source = new TextEncoder().encode(converted.source)
  const files = converted.files.map(({ path, data }) => entryOf(`${dir}${path}`, data))
  // `template.docx` would become `template.typ`, the name of its own template.
  let main = `${dir}${stem(basename(document.path))}.typ`
  if (files.some(({ path }) => path === main)) main = `${dir}${stem(basename(document.path))} (document).typ`
  const made = [entryOf(main, source), ...files]
  const taken = new Set(made.map(({ path }) => path))
  // The document itself is replaced; a file at a path the conversion uses gives way to the document's.
  const rest = entries.filter((entry) => entry !== document && !taken.has(entry.path))
  return { entries: [...made, ...rest], notes: converted.notes, main }
}

/** What importing some files means: the main document and the files next to it. */
export interface ImportPlan {
  main: ImportEntry
  /** The page title: the top folder's name, else the main file's. */
  title: string
  /** Other files, with paths relative to the main file's folder. */
  files: { path: string; entry: ImportEntry }[]
  /** Files left out: outside the main file's folder, hidden, or too big. */
  skipped: number
}

/**
 * Decides which file is the document: `preferred` when given (a converted
 * document, beside the template it brought), else `main.typ` nearest the top,
 * else the only `.typ` file at the top, else the shallowest `.typ` file
 * (alphabetically). `undefined` when there is no `.typ` file at all.
 */
export function planImport(picked: readonly ImportEntry[], preferred?: string): ImportPlan | undefined {
  const entries = picked.filter(({ path }) => !skippedDir(path))
  const typ = entries.filter(({ path }) => path.toLowerCase().endsWith(".typ")).sort((a, b) => depth(a.path) - depth(b.path) || a.path.localeCompare(b.path))
  const first = typ[0]
  if (!first) return undefined
  const atTop = typ.filter(({ path }) => depth(path) === depth(first.path))
  const main =
    typ.find(({ path }) => path === preferred) ??
    typ.find(({ path }) => basename(path).toLowerCase() === "main.typ") ??
    (atTop.length === 1 ? atTop[0]! : first)
  const dir = main.path.includes("/") ? main.path.slice(0, main.path.lastIndexOf("/") + 1) : ""
  const title = main.path.includes("/") ? main.path.slice(0, main.path.indexOf("/")) : stem(main.path)
  let skipped = picked.length - entries.length
  const files: ImportPlan["files"] = []
  for (const entry of entries) {
    if (entry === main) continue
    const path = entry.path.startsWith(dir) ? entry.path.slice(dir.length) : ""
    if (!isProjectPath(path) || basename(path).startsWith(".") || entry.size > MAX_FILE_BYTES) skipped++
    else files.push({ path, entry })
  }
  return { main, title, files, skipped }
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * The page `picked` makes: zips unpacked, a document converted, the plan read.
 * Throws an `ImportError` saying why when there is nothing to import or a file
 * can't be read (main's messages). `preferred` is the main document's path when
 * the caller knows it (a folder's project).
 */
export async function readImport(picked: readonly ImportEntry[], convert: Convert, preferred?: string): Promise<ImportedPage> {
  let expanded: ImportEntry[]
  try {
    expanded = await expandZips(picked)
  } catch (error) {
    throw new ImportError(`Couldn't read that zip: ${reason(error)}`)
  }
  let converted: ConvertedImport
  try {
    converted = await convertImports(expanded, convert)
  } catch (error) {
    throw new ImportError(`Couldn't convert that document: ${reason(error)}`)
  }
  const plan = planImport(converted.entries, converted.main ?? preferred)
  if (!plan) throw new ImportError("Nothing to import: no .typ, .docx or Markdown file there")
  const source = new TextDecoder().decode(await plan.main.read())
  const files = await Promise.all(plan.files.map(async ({ path, entry }) => ({ path, data: await entry.read() })))
  return { title: plan.title, source, files, skipped: plan.skipped, notes: converted.notes }
}

/** What the sidebar says once the page is made (main's notice). */
export function importedMessage(page: Pick<ImportedPage, "title" | "files" | "skipped" | "notes">): string {
  const kept = page.files.length ? ` with ${page.files.length} file${page.files.length === 1 ? "" : "s"}` : ""
  const left = page.skipped ? ` (${page.skipped} left out)` : ""
  const notes = page.notes.length ? `. ${page.notes.join(", ")}` : ""
  return `Imported ${page.title}${kept}${left}${notes}`
}

/** The kinds the sidebar's Import menu offers (main's `IMPORT_ACCEPT`), as file dialog filters. */
export const IMPORT_KINDS = {
  /** A Typst document, a `.mycel` file or a `.zip`, with the files it uses. */
  typst: { label: "Typst document, .mycel or .zip", extensions: ["typ", "mycel", "zip", "bib", "yml", "yaml", "csv", "json", "toml", "txt", "xml", "svg", "png", "jpg", "jpeg", "gif", "webp"], multiple: true },
  /** A Word document, converted. */
  word: { label: "Word document", extensions: ["docx"], multiple: false },
  /** Markdown, converted, with the images it shows. */
  markdown: { label: "Markdown", extensions: ["md", "markdown", "png", "jpg", "jpeg", "gif", "webp", "svg"], multiple: true },
} as const

export type ImportKind = keyof typeof IMPORT_KINDS

/** `file:` URLs (a desktop drop) as paths (`file:///C:/a` as `C:/a`); other schemes are left out. */
export function pathsOfUris(uris: readonly string[]): string[] {
  const out: string[] = []
  for (const uri of uris) {
    if (!uri.startsWith("file://")) continue
    // `file://host/path`: the host (usually empty, or `localhost`) ends at the next slash.
    const rest = uri.slice("file://".length)
    const slash = rest.indexOf("/")
    if (slash < 0) continue
    try {
      const path = decodeURIComponent(rest.slice(slash).split(/[?#]/)[0]!)
      out.push(/^\/[A-Za-z]:\//.test(path) ? path.slice(1) : path)
    } catch {
      // A broken escape: not a path.
    }
  }
  return out
}
