// Files on disk: `.typ` and `.mycel` documents opened with the system dialog
// or from the recent list, saving, outside changes, export dialogs, importing
// other formats, and opening files the system hands the app.
//
// Files are keyed by their absolute path, which Rust only accepts for files it
// opened (the UI never names a path of its own, except the files and folders
// dropped on the app for an import: `readDroppedFiles`). As in main (`link_*`), an
// opened file can also be a workspace page linked to its path (`linkOpened`,
// `linkOf`, `pageOfPath`, `openedPages`); `copyIntoWorkspace` makes an
// unlinked page from it.
import { Application } from "nsh/desktop"
import { Files, Pages, type ConvertedDocument as NativeConverted, type Opened, type Recent } from "mycel-native"
import type { EngineId } from "./engine"
import { toPageMeta, type PageMeta } from "./workspace"

export type { Opened, Recent }

/** How an opened file compares with what Mycel last read or wrote. */
export type DiskState = "same" | "changed" | "missing"

/** A save: `"changed"` when the file changed on disk since Mycel last read or wrote it, and nothing was written. */
export type SaveOutcome = "saved" | "changed"

/** A document converted from another format (`.docx`, Markdown). */
export interface ConvertedDocument {
  /** The page's Typst source. */
  source: string
  /** The document's own title (`.docx` properties, Markdown front matter). */
  title?: string
  /** Files the document carries, relative to it (a `.docx`'s `media/image1.png`). */
  files: { path: string; data: Uint8Array }[]
  /** Files next to the document that it refers to, relative to it. */
  references: string[]
  /** What wasn't converted, for the user (`2 footnotes left out`). */
  notes: string[]
}

/** Extensions `convertDocument` reads, lowercase. */
export const CONVERT_EXTENSIONS = [".docx", ".md", ".markdown"] as const

function diskState(value: string): DiskState {
  if (value === "same" || value === "changed" || value === "missing") return value
  throw new TypeError(`unknown file state ${JSON.stringify(value)}`)
}

function saveOutcome(value: string): SaveOutcome {
  if (value === "saved" || value === "changed") return value
  throw new TypeError(`unknown save outcome ${JSON.stringify(value)}`)
}

// ---------------------------------------------------------------------------
// Opening
// ---------------------------------------------------------------------------

/** Asks for a `.typ` or `.mycel` file with the system's dialog and opens it; `null` when cancelled. */
export function openDialog(): Promise<Opened | null> {
  return Files.openDialog()
}

/** Opens file `path` of the recent list. */
export async function openRecent(path: string): Promise<Opened> {
  return Files.openRecent(path)
}

/** Opens file `path` the system handed the app (command line, file manager); it joins the recent list. */
export function openPath(path: string): Promise<Opened> {
  return Files.openPath(path)
}

/**
 * Calls `listener` with the absolute paths of files the system opens the app
 * with (`nsh.json` `fileTypes`), those that launched it included; then
 * `openPath` each. Returns a function that stops listening.
 */
export function onOpenFiles(listener: (paths: string[]) => void): () => void {
  return Application.on("openFiles", (files) => listener([...files.paths]))
}

/** The recent list, most recent first. */
export async function recentFiles(): Promise<Recent[]> {
  return Files.recent()
}

/** Empties the recent list. */
export async function clearRecent(): Promise<void> {
  Files.clearRecent()
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

/**
 * Saves `source` to opened file `path` unless it changed on disk (`force`
 * overwrites it). A `.mycel` file is written with its files, the packages
 * engine `engineId`'s last compile used and a thumbnail.
 */
export async function saveFile(path: string, source: string, force: boolean, engineId: EngineId): Promise<SaveOutcome> {
  return saveOutcome(await Files.save(path, source, force, engineId))
}

/**
 * Asks where to save `source` (titled `title`), saves it there and opens that
 * file; `null` when cancelled. The name's extension picks the format; `from`
 * is the opened file whose files go along.
 */
export function saveFileAs(source: string, title: string, from: string | null, engineId: EngineId): Promise<Opened | null> {
  return Files.saveAs(source, title, from, engineId)
}

/** Asks where to save `data` (an export), suggesting `name`; resolves the path, or `null` when cancelled. */
export function saveBytesDialog(name: string, data: Uint8Array): Promise<string | null> {
  return Files.saveBytes(name, data)
}

// ---------------------------------------------------------------------------
// Outside changes
// ---------------------------------------------------------------------------

/** How opened file `path` compares with what Mycel last read or wrote. */
export async function checkFile(path: string): Promise<DiskState> {
  return diskState(Files.check(path))
}

/** Opened file `path` read again, as it is on disk now. */
export async function reloadFile(path: string): Promise<Opened> {
  return Files.reload(path)
}

/**
 * Calls `listener` with `"changed"` or `"missing"` whenever opened file `path`
 * differs from what Mycel last read or wrote, until the returned function is
 * called.
 */
export function watchFile(path: string, listener: (state: Exclude<DiskState, "same">) => void): () => void {
  return Files.on("change", path, (value) => {
    const state = diskState(value)
    if (state !== "same") listener(state)
  })
}

/**
 * Gives engine `engineId` the files of opened file `path` that `source` (its
 * text in the editor) refers to, each at `/` + its path; resolves the files
 * given.
 */
export function loadFiles(engineId: EngineId, path: string, source: string): Promise<string[]> {
  return Files.load(engineId, path, source)
}

// ---------------------------------------------------------------------------
// An opened file's place on disk
// ---------------------------------------------------------------------------

/** Shows opened file `path` in the system's file manager. */
export function revealInFolder(path: string): Promise<void> {
  return Files.reveal(path)
}

/** Renames opened file `path` to `name` (same folder and extension, never over a file); resolves the new path. */
export function renameFile(path: string, name: string): Promise<string> {
  return Files.rename(path, name)
}

/**
 * Stops tracking opened file `path`: it can't be saved, checked or read any
 * more (the file stays; a watch stops with its own stop function).
 */
export async function closeFile(path: string): Promise<void> {
  Files.close(path)
}

/**
 * Makes (or finds) the workspace page linked to opened file `path`: its
 * content is the file's, it is listed under "Open files" (`PageMeta.file` is
 * `path`), and it stays out of the tree. Resolves the page's id. Closing the
 * file is `closeFile` and then `deletePage`.
 */
export function linkPage(path: string): Promise<string> {
  return Pages.linkPage(path)
}

/**
 * Makes an ordinary workspace page from the page linked to opened file `path`
 * (its blocks, template and files, unsaved changes included: flush pending
 * edits first); the file stays open. Resolves the new page's id.
 */
export function copyIntoWorkspace(path: string): Promise<string> {
  return Files.copyIntoWorkspace(path)
}

// ---------------------------------------------------------------------------
// Opened files as workspace pages
// ---------------------------------------------------------------------------
// As in main (`link_*`), an opened file can be a workspace page linked to its
// path: the page holds the document, the link remembers the file and the
// source last read or written, and the page leaves the tree for "Open files".

/** A page's link to the file it was opened from. */
export interface FileLink {
  /** The file's absolute path. */
  path: string
  /** The page's Typst source when Mycel last read or wrote the file: the page has unsaved changes while its source differs. */
  saved: string
}

/** The page an opened file is linked to. */
export interface LinkedPage {
  pageId: string
  /** The file changed on disk since Mycel last read or wrote it. */
  changed: boolean
}

/**
 * Links page `pageId` to opened file `path`, with `saved` its source as read
 * or written. A page linked elsewhere leaves its old path; a path linked to
 * another page moves to this one.
 */
export function linkOpened(pageId: string, path: string, saved: string): Promise<void> {
  return Pages.linkOpened(pageId, path, saved)
}

/** The file page `pageId` is linked to, or `null`. */
export async function linkOf(pageId: string): Promise<FileLink | null> {
  return (await Pages.linkOf(pageId)) ?? null
}

/**
 * Replaces linked page `pageId`'s content with its file's as it is on disk now
 * ("load theirs"), dropping the page's unsaved edits, and links it to the file
 * as it is. Flush pending edits first, then open the page again: the editor's
 * copy is stale, and edits aren't written until the page is checked again.
 * "Keep mine" is `saveFile(…, force: true)`.
 */
export async function reloadLinked(pageId: string): Promise<void> {
  return Pages.reloadLinked(pageId)
}

/** The page opened file `path` is linked to, or `null`. */
export async function pageOfPath(path: string): Promise<LinkedPage | null> {
  return (await Pages.pageOfPath(path)) ?? null
}

/** The pages linked to files: the "Open files" list, outside the page tree. */
export async function openedPages(): Promise<PageMeta[]> {
  return (await Pages.openedPages()).map(toPageMeta)
}

// ---------------------------------------------------------------------------
// Importing other formats
// ---------------------------------------------------------------------------

/** Whether `name`'s extension is a format `convertDocument` reads. */
export function canConvert(name: string): boolean {
  const lower = name.toLowerCase()
  return CONVERT_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

function converted(document: NativeConverted): ConvertedDocument {
  const { title, ...rest } = document
  return title === null || title === undefined ? rest : { ...rest, title }
}

/**
 * Asks for a `.docx`, Markdown, `.typ` or `.mycel` file with the system's
 * dialog and reads it (a `.docx` or Markdown file converted, a `.typ` as it
 * is), with the files next to it that it refers to (a missing image becomes
 * its alt text and a note); `null` when cancelled. Nothing is linked: it is a
 * copy. `workspace.importPage` makes the page.
 */
export async function importDialog(): Promise<ConvertedDocument | null> {
  const document = await Files.importDialog()
  return document ? converted(document) : null
}

/**
 * Converts document `name` (`bytes`, a dropped file) into Typst; `present`
 * are the files next to it the caller has, so `references` lists only others.
 * Rejects for an unknown format or a broken file, with a message for people.
 */
export async function convertDocument(name: string, bytes: Uint8Array, present?: readonly string[]): Promise<ConvertedDocument> {
  return converted(await Files.convert(name, bytes, present ? [...present] : null))
}

/** A file read for an import, its path relative to what was dropped (a folder's files start with its name). */
export interface DroppedFile {
  path: string
  data: Uint8Array
}

/**
 * Reads files and folders the user dropped on the app (`paths`, absolute, from
 * `onFileDrop`'s `file:` URLs) for an import, folders walked: `.git`,
 * `node_modules`, `__MACOSX`, `.DS_Store` and links inside a folder left out
 * (a dropped link is followed), files over 25 MB
 * left out, and nothing past 200 MB in all. Nothing is opened, linked or put
 * in Recent. Rejects, with a message for people, a relative path or one that
 * doesn't exist. The folder import reads its picked folder the same way.
 */
export function readDroppedFiles(paths: readonly string[]): Promise<DroppedFile[]> {
  return Files.readDropped([...paths])
}

/**
 * The page as a `.mycel` file's bytes (a zip of `main.typ`, the page's files,
 * the packages engine `engineId`'s last compile used, `mycel.json` and the
 * thumbnail), for Export (the dialog then asks where to save it). `from` is
 * the opened file whose files go along, `null` for a workspace page.
 */
export function exportBundle(source: string, title: string, from: string | null, engineId: EngineId): Promise<Uint8Array> {
  return Files.bundle(source, title, from, engineId)
}
