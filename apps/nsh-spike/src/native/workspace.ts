// The workspace: the registry of workspaces, the page index (the tree, stars,
// recent), opening and editing a page, a page's files and the asset store.
//
// Shaped after `@mycel/store`'s `Workspace` and `WorkspaceRegistry`. Rust owns
// the Yjs documents: a page crosses as its blocks (`BlockJson`) and its Typst,
// never as a `Y.Doc`. The open → check → edit → close contract of `Pages`
// stays (see `src/pages/pages.ts`): edits are written only after `checkPage`
// said `null`.
import { Pages, Workspaces, type Page, type PageInfo } from "mycel-native"
import type { BlockJson, EngineId } from "./engine"
import { notNative } from "./not-native"

export type { Page, PageInfo }

// ---------------------------------------------------------------------------
// Types (copied from `core/packages/store/src`)
// ---------------------------------------------------------------------------

/** A page (a document) or a folder (a container without content). */
export type NodeKind = "page" | "folder"

/**
 * A page or folder in the workspace index (main's `PageMeta`). `listPages`
 * always fills `titleSource` and `createdAt` (0 when the index never had
 * one); they stay optional so a fixture can leave them out.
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
  return Workspaces.list()
}

/** The workspace open now. */
export function currentWorkspace(): Promise<WorkspaceEntry> {
  return Workspaces.current()
}

/** Makes a workspace named `name` (it isn't opened). */
export function createWorkspace(name: string): Promise<WorkspaceEntry> {
  return Workspaces.create(name)
}

/** Renames workspace `id`. */
export function renameWorkspace(id: string, name: string): Promise<void> {
  return Workspaces.rename(id, name)
}

/** Closes the open workspace (its pages saved) and opens workspace `id`; the page list changes. */
export function switchWorkspace(id: string): Promise<void> {
  return Workspaces.switchTo(id)
}

/** Deletes workspace `id`, its pages and the assets no other workspace uses; refused for the open one and the last one. */
export function deleteWorkspace(id: string): Promise<void> {
  return Workspaces.delete(id)
}

/** The open workspace's settings. */
export async function workspaceSettings(): Promise<WorkspaceSettings> {
  const settings = await Workspaces.settings()
  return { editorLook: settings.editorLook === "mycel" ? "mycel" : "template" }
}

/** Changes the open workspace's settings. */
export function setWorkspaceSettings(settings: WorkspaceSettings): Promise<void> {
  return Workspaces.setSettings(settings)
}

// ---------------------------------------------------------------------------
// The page index
// ---------------------------------------------------------------------------

/** Rust's `PageInfo` as a `PageMeta` (its `kind` checked). */
export function toPageMeta(info: PageInfo): PageMeta {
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
    titleSource: info.titleSource === "manual" ? "manual" : "auto",
    file: info.file ?? null,
    createdAt: info.createdAt,
    updatedAt: info.updatedAt,
  }
}

/** Every page and folder of the tree (not open-file pages), ordered among their siblings. */
export async function listPages(): Promise<PageMeta[]> {
  return Pages.list().map(toPageMeta)
}

/** Makes a page (or folder) titled `title` at the end of `parentId`'s children; resolves its id. */
export async function createPage(
  title = "Untitled",
  options: { parentId?: string | null; kind?: NodeKind } = {},
): Promise<string> {
  return Pages.create(title, options.parentId ?? null, options.kind ?? "page")
}

/**
 * Makes a page titled `title` at the end of the top level from Typst `source`
 * and its `files` (an import: `files.importDialog`, `files.convertDocument`);
 * linked to nothing, its title follows its first heading from then on.
 * Resolves its id.
 */
export function importPage(title: string, source: string, files: readonly { path: string; data: Uint8Array }[]): Promise<string> {
  return Pages.import(title, source, files.map(({ path, data }) => ({ path, data })))
}

/** Renames page `id`; its title stops following its first heading. */
export async function renamePage(id: string, title: string): Promise<void> {
  Pages.rename(id, title)
}

/**
 * Lets page `id`'s title follow its first heading again (an empty name in the
 * sidebar's rename); `autoTitle` is the title now, when the caller has the
 * document open.
 */
export function followContent(id: string, autoTitle?: string): Promise<void> {
  return Pages.followContent(id, autoTitle ?? null)
}

/** Moves page `id` under `parentId`, before sibling `beforeId` (else last); `false` when that would put it inside itself. */
export async function movePage(id: string, parentId: string | null, beforeId?: string): Promise<boolean> {
  return Pages.moveTo(id, parentId, beforeId ?? null)
}

/** Stars or unstars page `id`. */
export async function setStarred(id: string, starred: boolean): Promise<void> {
  Pages.setStarred(id, starred)
}

/** Deletes page `id` and everything under it, with their documents (open ones among them are closed). */
export function deletePage(id: string): Promise<void> {
  return Pages.delete(id)
}

/** The pages page `id` links to (`mycel://page/…` links). */
export function linksFrom(id: string): Promise<PageMeta[]> {
  return Pages.linksFrom(id).then((pages) => pages.map(toPageMeta))
}

/** The pages that link to page `id` (not `id` itself), by title; pages not opened since are read once. */
export function linkedFrom(id: string): Promise<PageMeta[]> {
  return Pages.linkedFrom(id).then((pages) => pages.map(toPageMeta))
}

/**
 * Calls `listener` whenever the index changes (a page made, renamed, moved,
 * edited; another app's edits to the same database) until the returned
 * function is called; then `listPages` again.
 */
export function onPagesChanged(listener: () => void): () => void {
  return Pages.on("change", () => listener())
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

/**
 * Writes document attributes `attrs` (`template`, `defaultTemplateArgs`; a
 * `null` value removes one) into open page `id`'s `attrs` map, beside its
 * blocks: `editPage` writes the blocks only, as main's Yjs binding does, and
 * its Typst then carries these. Rejects while the page is read-only. Rust
 * writes synchronously (as `Pages.edit`), before this returns its promise, so
 * an edit made right after is saved with them in its Typst.
 */
export async function writePageAttrs(id: string, attrs: Record<string, unknown>): Promise<void> {
  void id
  void attrs
  return notNative("workspace.writePageAttrs")
}

/** Lets open page `id` go (its edits are saved as made). */
export async function closePage(id: string): Promise<void> {
  Pages.close(id)
}

// ---------------------------------------------------------------------------
// A page's files and the asset store
// ---------------------------------------------------------------------------

function pageFileKind(value: string): PageFile["kind"] {
  if (value === "asset" || value === "source") return value
  throw new TypeError(`unknown page file kind ${JSON.stringify(value)}`)
}

/** Page `id`'s files, by path. */
export function listPageFiles(id: string): Promise<PageFile[]> {
  return Pages.files(id).then((files) => files.map((file) => ({ ...file, kind: pageFileKind(file.kind) })))
}

/**
 * `found` as bytes. Rust's are a Uint8Array already; a module stood in by a
 * whole-window test (`pane/fixture/fakeWorkspace.ts`) hands its Uint8Array
 * across as a plain object with numbered keys.
 */
function asBytes(found: Uint8Array): Uint8Array {
  if (found instanceof Uint8Array) return found
  const values = found as unknown as Record<string, number>
  return Uint8Array.from({ length: Object.keys(values).length }, (_, i) => values[i] ?? 0)
}

/** File `path` of page `id`; `null` when it has none there. */
export function readPageFile(id: string, path: string): Promise<Uint8Array | null> {
  return Pages.readFile(id, path).then((found) => (found ? asBytes(found) : null))
}

/**
 * Adds or replaces file `path` of page `id` (text files under 1 MiB as
 * sources, others as assets); an engine showing the page gets it.
 */
export function writePageFile(id: string, path: string, data: Uint8Array): Promise<void> {
  return Pages.writeFile(id, path, data)
}

/**
 * Replaces UTF-16 offsets `from`..`to` of text file `path` of page `id` with
 * `insert`, as one delete and one insert in the file's Y.Text, so an edit made
 * elsewhere meanwhile merges with it instead of being written over (main's
 * `SourceFileView.vue`). Rejects when `path` isn't a text file of the page.
 */
export async function editPageFile(id: string, path: string, edit: { from: number; to: number; insert: string }): Promise<void> {
  void id
  void path
  void edit
  return notNative("workspace.editPageFile")
}

/** Renames file `from` of page `id` to `to`; `false` when `to` is taken. */
export function renamePageFile(id: string, from: string, to: string): Promise<boolean> {
  return Pages.renameFile(id, from, to)
}

/** Removes file `path` from page `id` (its asset stays until collected). */
export function removePageFile(id: string, path: string): Promise<void> {
  return Pages.removeFile(id, path)
}

/** Stores `bytes` in the asset store; resolves their key (content-addressed). */
export function putAsset(bytes: Uint8Array): Promise<string> {
  return Pages.putAsset(bytes)
}

/** Asset `key`'s bytes; `null` when there is none. */
export function getAsset(key: string): Promise<Uint8Array | null> {
  return Pages.getAsset(key).then((found) => found ?? null)
}

/** Deletes the assets no page, library entry or workspace uses; resolves how many went. */
export function collectAssets(): Promise<number> {
  return Pages.collectAssets()
}
