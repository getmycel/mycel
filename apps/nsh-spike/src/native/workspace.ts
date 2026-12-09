// The workspace: the registry of workspaces, the page index (the tree, stars,
// recent), opening and editing a page, a page's files and the asset store.
//
// Shaped after `@mycel/store`'s `Workspace` and `WorkspaceRegistry`. Rust owns
// the Yjs documents: a page crosses as its blocks (`BlockJson`) and its Typst,
// never as a `Y.Doc`. The open → check → edit → close contract of `Pages`
// stays (see `src/pages/pages.ts`): edits are written only after `checkPage`
// said `null`.
import { Pages, type Page, type PageInfo } from "mycel-native"
import type { BlockJson, EngineId } from "./engine"
import { NotNative, notNative } from "./not-native"

export type { Page, PageInfo }

// ---------------------------------------------------------------------------
// Types (copied from `core/packages/store/src`)
// ---------------------------------------------------------------------------

/** A page (a document) or a folder (a container without content). */
export type NodeKind = "page" | "folder"

/**
 * A page or folder in the workspace index (main's `PageMeta`). `titleSource`
 * and `createdAt` are optional until Rust's `PageInfo` carries them
 * (NATIVE_TODO.md); they are never made up here.
 */
export interface PageMeta {
  id: string
  kind: NodeKind
  /** The containing page or folder; `null` at the top level. */
  parentId: string | null
  /** Position among its siblings (ascending, fractional). */
  order: number
  starred: boolean
  title: string
  /** `manual` once the user renamed the page; `auto` titles follow the document. */
  titleSource?: "auto" | "manual"
  /** The file on disk a desktop open-file page stands for; such pages aren't in the tree. */
  file: string | null
  /** Milliseconds since the epoch. */
  createdAt?: number
  updatedAt: number
}

/** One workspace on this device. */
export interface WorkspaceEntry {
  id: string
  name: string
  /** What its storage names start with: `""` for the first workspace. */
  prefix: string
  /** Milliseconds since the epoch. */
  createdAt: number
}

/** A workspace's settings, kept in its index. */
export interface WorkspaceSettings {
  /** `"template"` follows the page's template (body font, headings), `"mycel"` always uses Mycel's look. */
  editorLook: "template" | "mycel"
}

/**
 * One of a page's files: a binary one (an image, a font, in the asset store)
 * or an editable text one (a `.typ` chapter, a `.bib`), by its path relative
 * to the page (`assets/photo.png`).
 */
export interface PageFile {
  path: string
  /** `"asset"`: bytes in the asset store; `"source"`: text kept in the page's document. */
  kind: "asset" | "source"
  /** Its size in bytes. */
  size: number
}

// ---------------------------------------------------------------------------
// Workspaces
// ---------------------------------------------------------------------------

/** Every workspace on this device, the first one first, then oldest first. */
export function listWorkspaces(): Promise<WorkspaceEntry[]> {
  return notNative("workspace.listWorkspaces")
}

/** The workspace open now. */
export function currentWorkspace(): Promise<WorkspaceEntry> {
  return notNative("workspace.currentWorkspace")
}

/** Makes a workspace named `name` (it isn't opened). */
export function createWorkspace(name: string): Promise<WorkspaceEntry> {
  return notNative("workspace.createWorkspace")
}

/** Renames workspace `id`. */
export function renameWorkspace(id: string, name: string): Promise<void> {
  return notNative("workspace.renameWorkspace")
}

/** Closes the open workspace (its pages saved) and opens workspace `id`; the page list changes. */
export function switchWorkspace(id: string): Promise<void> {
  return notNative("workspace.switchWorkspace")
}

/** Deletes workspace `id`, its pages and the assets no other workspace uses; refused for the open one and the last one. */
export function deleteWorkspace(id: string): Promise<void> {
  return notNative("workspace.deleteWorkspace")
}

/** The open workspace's settings. */
export function workspaceSettings(): Promise<WorkspaceSettings> {
  return notNative("workspace.workspaceSettings")
}

/** Changes the open workspace's settings. */
export function setWorkspaceSettings(settings: WorkspaceSettings): Promise<void> {
  return notNative("workspace.setWorkspaceSettings")
}

// ---------------------------------------------------------------------------
// The page index
// ---------------------------------------------------------------------------

function toMeta(info: PageInfo): PageMeta {
  if (info.kind !== "page" && info.kind !== "folder") {
    throw new TypeError(`page ${info.id} has an unknown kind ${JSON.stringify(info.kind)}`)
  }
  return {
    id: info.id,
    kind: info.kind,
    parentId: info.parentId ?? null,
    order: info.order,
    starred: info.starred,
    title: info.title,
    file: info.file ?? null,
    updatedAt: info.updatedAt,
  }
}

/** Every page and folder of the tree (not open-file pages), ordered among their siblings. */
export async function listPages(): Promise<PageMeta[]> {
  return Pages.list().map(toMeta)
}

/** Makes a page (or folder) titled `title` at the end of `parentId`'s children; resolves its id. */
export function createPage(
  title = "Untitled",
  options: { parentId?: string | null; kind?: NodeKind } = {},
): Promise<string> {
  return notNative("workspace.createPage")
}

/** Renames page `id`; its title stops following its first heading. */
export function renamePage(id: string, title: string): Promise<void> {
  return notNative("workspace.renamePage")
}

/**
 * Lets page `id`'s title follow its first heading again (an empty name in the
 * sidebar's rename); `autoTitle` is the title now, when the caller has the
 * document open.
 */
export function followContent(id: string, autoTitle?: string): Promise<void> {
  return notNative("workspace.followContent")
}

/** Moves page `id` under `parentId`, before sibling `beforeId` (else last); `false` when that would put it inside itself. */
export function movePage(id: string, parentId: string | null, beforeId?: string): Promise<boolean> {
  return notNative("workspace.movePage")
}

/** Stars or unstars page `id`. */
export function setStarred(id: string, starred: boolean): Promise<void> {
  return notNative("workspace.setStarred")
}

/** Deletes page `id` and everything under it, with their documents. */
export function deletePage(id: string): Promise<void> {
  return notNative("workspace.deletePage")
}

/** The pages page `id` links to (`mycel://page/…` links). */
export function linksFrom(id: string): Promise<PageMeta[]> {
  return notNative("workspace.linksFrom")
}

/** The pages that link to page `id`. */
export function linkedFrom(id: string): Promise<PageMeta[]> {
  return notNative("workspace.linkedFrom")
}

/**
 * Calls `listener` whenever the index changes (a page made, renamed, moved,
 * edited; another app's edits to the same database) until the returned
 * function is called; then `listPages` again.
 */
export function onPagesChanged(listener: () => void): () => void {
  throw new NotNative("workspace.onPagesChanged")
}

/** `pages`' children of `parentId` (`null`: the top level), in their order. */
export function childrenOf(pages: readonly PageMeta[], parentId: string | null): PageMeta[] {
  return pages.filter((p) => p.parentId === parentId && p.file === null).sort((a, b) => a.order - b.order)
}

/** `pages`' `limit` most recently edited pages (not folders), newest first. */
export function recentPages(pages: readonly PageMeta[], limit = 5): PageMeta[] {
  return pages
    .filter((p) => p.kind === "page" && p.file === null)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, limit)
}

/** `pages`' starred ones, by title. */
export function starredPages(pages: readonly PageMeta[]): PageMeta[] {
  return pages.filter((p) => p.starred && p.file === null).sort((a, b) => a.title.localeCompare(b.title))
}

/** The pages and folders page `id` is in, the top level first. */
export function ancestorsOf(pages: readonly PageMeta[], id: string): PageMeta[] {
  const byId = new Map(pages.map((p) => [p.id, p]))
  const out: PageMeta[] = []
  const seen = new Set<string>([id])
  let parent = byId.get(id)?.parentId ?? null
  while (parent !== null && !seen.has(parent)) {
    seen.add(parent)
    const meta = byId.get(parent)
    if (!meta) break
    out.unshift(meta)
    parent = meta.parentId
  }
  return out
}

// ---------------------------------------------------------------------------
// An open page
// ---------------------------------------------------------------------------

/** Opens page `id`: its blocks, its Typst, and its files given to engine `engineId`. */
export function openPage(id: string, engineId: EngineId): Promise<Page> {
  return Pages.open(id, engineId)
}

/** `null` when the editor's `blocks` of page `id`, just opened, write back as no change; else where they differ (keep it read-only). */
export async function checkPage(id: string, blocks: BlockJson): Promise<string | null> {
  return Pages.check(id, blocks)
}

/** Writes the editor's `blocks` into open page `id` (title and `updatedAt` follow); resolves its Typst. */
export async function editPage(id: string, blocks: BlockJson): Promise<string> {
  return Pages.edit(id, blocks)
}

/** Lets open page `id` go (its edits are saved as made). */
export async function closePage(id: string): Promise<void> {
  Pages.close(id)
}

// ---------------------------------------------------------------------------
// A page's files and the asset store
// ---------------------------------------------------------------------------

/** Page `id`'s files, by path. */
export function listPageFiles(id: string): Promise<PageFile[]> {
  return notNative("workspace.listPageFiles")
}

/** File `path` of page `id`; `null` when it has none there. */
export function readPageFile(id: string, path: string): Promise<Uint8Array | null> {
  return notNative("workspace.readPageFile")
}

/**
 * Adds or replaces file `path` of page `id` (text files under 1 MiB as
 * sources, others as assets); an engine showing the page gets it.
 */
export function writePageFile(id: string, path: string, data: Uint8Array): Promise<void> {
  return notNative("workspace.writePageFile")
}

/** Renames file `from` of page `id` to `to`; `false` when `to` is taken. */
export function renamePageFile(id: string, from: string, to: string): Promise<boolean> {
  return notNative("workspace.renamePageFile")
}

/** Removes file `path` from page `id` (its asset stays until collected). */
export function removePageFile(id: string, path: string): Promise<void> {
  return notNative("workspace.removePageFile")
}

/** Stores `bytes` in the asset store; resolves their key (content-addressed). */
export function putAsset(bytes: Uint8Array): Promise<string> {
  return notNative("workspace.putAsset")
}

/** Asset `key`'s bytes; `null` when there is none. */
export function getAsset(key: string): Promise<Uint8Array | null> {
  return notNative("workspace.getAsset")
}

/** Deletes the assets no page, library entry or workspace uses; resolves how many went. */
export function collectAssets(): Promise<number> {
  return notNative("workspace.collectAssets")
}
