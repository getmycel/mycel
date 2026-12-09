// Folder projects: folders of Typst files the user added to the sidebar, the
// projects found in them, and a project's other files (chapters, images,
// bibliographies) next to its main file.
//
// A project opens as its main `.typ` (an `Opened`, as `files.openDialog`
// gives): saving the main file is `files.saveFile`; its other files are
// written here, keyed by the opened main file's path and their path relative
// to its folder.
import { Storage } from "nsh"
import type { Opened } from "mycel-native"
import type { SaveOutcome } from "./files"
import { notNative } from "./not-native"

/** A Typst project found in a local folder. */
export interface FolderProject {
  /** The project's main `.typ` (absolute). */
  path: string
  /** The same, relative to the folder. */
  rel: string
  /** Its folder's name for a `main.typ`, else the file's name. */
  title: string
}

// ---------------------------------------------------------------------------
// The sidebar's folders (kept in the app's storage)
// ---------------------------------------------------------------------------

const FOLDERS_KEY = "mycel:local-folders"

/** The folders the user added to the sidebar, in the order added. */
export async function localFolders(): Promise<string[]> {
  const raw = await Storage.getItem(FOLDERS_KEY)
  if (raw === null) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    console.warn(`${FOLDERS_KEY} isn't JSON; starting with no folders`)
    return []
  }
  return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : []
}

/** Adds folder `path` to the sidebar's list (once). */
export async function addLocalFolder(path: string): Promise<void> {
  const folders = await localFolders()
  if (!folders.includes(path)) await Storage.setItem(FOLDERS_KEY, JSON.stringify([...folders, path]))
}

/** Takes folder `path` off the sidebar's list (the folder stays). */
export async function removeLocalFolder(path: string): Promise<void> {
  const folders = await localFolders()
  await Storage.setItem(FOLDERS_KEY, JSON.stringify(folders.filter((p) => p !== path)))
}

// ---------------------------------------------------------------------------
// Folders on disk
// ---------------------------------------------------------------------------

/** Asks for a folder with the system's dialog; `null` when cancelled. Rust may read it from then on. */
export function pickFolder(): Promise<string | null> {
  return notNative("project.pickFolder")
}

/** The Typst projects in folder `path` (one picked or in `localFolders`). */
export function scanFolder(path: string): Promise<FolderProject[]> {
  return notNative("project.scanFolder")
}

/** Opens a project's main `.typ` (from `scanFolder`), as `files.openDialog` would; it joins the recent list. */
export function openFolderProject(path: string): Promise<Opened> {
  return notNative("project.openFolderProject")
}

/** Writes a new file at `rel` under folder `dir` unless one is there; resolves whether it wrote. */
export function writeNewInFolder(dir: string, rel: string, data: Uint8Array): Promise<boolean> {
  return notNative("project.writeNewInFolder")
}

// ---------------------------------------------------------------------------
// A project's other files
// ---------------------------------------------------------------------------

/** File `rel` next to opened main file `path`; rejects when it is outside the folder or too large. */
export function readProjectFile(path: string, rel: string): Promise<Uint8Array> {
  return notNative("project.readProjectFile")
}

/**
 * Writes file `rel` next to opened main file `path` unless it changed on disk
 * since Mycel last read or wrote it, or exists and was never read (`force`
 * overwrites it).
 */
export function saveProjectFile(path: string, rel: string, data: Uint8Array, force = false): Promise<SaveOutcome> {
  return notNative("project.saveProjectFile")
}

/** After loading a project: its files `rels` count as known, as they are on disk now. */
export function noteProjectFiles(path: string, rels: readonly string[]): Promise<void> {
  return notNative("project.noteProjectFiles")
}

/** The files of opened main file `path`'s project that changed on disk since Mycel last read or wrote them. */
export function changedProjectFiles(path: string): Promise<string[]> {
  return notNative("project.changedProjectFiles")
}

/** Which of `rels` aren't next to opened main file `path`. */
export function missingProjectFiles(path: string, rels: readonly string[]): Promise<string[]> {
  return notNative("project.missingProjectFiles")
}
