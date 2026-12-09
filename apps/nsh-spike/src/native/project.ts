// Folder projects: folders of Typst files the user added to the sidebar, the
// projects found in them, and a project's other files (chapters, images,
// bibliographies) next to its main file.
//
// A project opens as its main `.typ` (an `Opened`, as `files.openDialog`
// gives): saving the main file is `files.saveFile`; its other files are
// written here, keyed by the opened main file's path and their path relative
// to its folder. Rust (`ext/project.rs`) reads only folders the user picked
// with the system's dialog or added to the sidebar's list, which it keeps.
import { Projects, type Opened } from "mycel-native"
import type { SaveOutcome } from "./files"

/** A Typst project found in a local folder. */
export interface FolderProject {
  /** The project's main `.typ` (absolute). */
  path: string
  /** The same, relative to the folder. */
  rel: string
  /** Its folder's name for a `main.typ`, else the file's name. */
  title: string
}

function saveOutcome(value: string): SaveOutcome {
  if (value === "saved" || value === "changed") return value
  throw new TypeError(`unknown save outcome ${JSON.stringify(value)}`)
}

// ---------------------------------------------------------------------------
// The sidebar's folders (kept by Rust in the app's data folder)
// ---------------------------------------------------------------------------

/** The folders the user added to the sidebar, in the order added. */
export async function localFolders(): Promise<string[]> {
  return Projects.folders()
}

/** Adds folder `path`, one `pickFolder` gave, to the sidebar's list (once); rejects for any other folder. */
export async function addLocalFolder(path: string): Promise<void> {
  Projects.addFolder(path)
}

/** Takes folder `path` off the sidebar's list (the folder stays); Mycel stops reading it. */
export async function removeLocalFolder(path: string): Promise<void> {
  Projects.forgetFolder(path)
}

// ---------------------------------------------------------------------------
// Folders on disk
// ---------------------------------------------------------------------------

/** Asks for a folder with the system's dialog; `null` when cancelled. Rust may read it from then on. */
export function pickFolder(): Promise<string | null> {
  return Projects.pickFolder()
}

/** The Typst projects in folder `path` (one picked or in `localFolders`). */
export function scanFolder(path: string): Promise<FolderProject[]> {
  return Projects.scan(path)
}

/** Opens a project's main `.typ` (from `scanFolder`), as `files.openDialog` would; it joins the recent list. */
export function openFolderProject(path: string): Promise<Opened> {
  return Projects.open(path)
}

/** Writes a new file at `rel` under folder `dir` (a picked one) unless one is there; resolves whether it wrote. */
export function writeNewInFolder(dir: string, rel: string, data: Uint8Array): Promise<boolean> {
  return Projects.writeNew(dir, rel, data)
}

// ---------------------------------------------------------------------------
// A project's other files
// ---------------------------------------------------------------------------

/** File `rel` next to opened main file `path`; rejects when it is outside the folder or too large. */
export function readProjectFile(path: string, rel: string): Promise<Uint8Array> {
  return Projects.read(path, rel)
}

/**
 * Writes file `rel` next to opened main file `path` unless it changed on disk
 * since Mycel last read or wrote it, or exists and was never read (`force`
 * overwrites it). `path` must be linked to a page (`files.linkPage`).
 */
export async function saveProjectFile(path: string, rel: string, data: Uint8Array, force = false): Promise<SaveOutcome> {
  return saveOutcome(await Projects.saveFile(path, rel, data, force))
}

/**
 * After loading a project: its files `rels` count as known, as they are on
 * disk now. Linking the page (`files.linkPage`) already notes the files it
 * took from the folder.
 */
export function noteProjectFiles(path: string, rels: readonly string[]): Promise<void> {
  return Projects.noteFiles(path, [...rels])
}

/** The files of opened main file `path`'s project that changed on disk since Mycel last read or wrote them. */
export function changedProjectFiles(path: string): Promise<string[]> {
  return Projects.changedFiles(path)
}

/** Which of `rels` aren't next to opened main file `path`. */
export function missingProjectFiles(path: string, rels: readonly string[]): Promise<string[]> {
  return Projects.missing(path, [...rels])
}
