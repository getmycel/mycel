// The page tree as data: which rows show, where a page may move to, and where
// a drag would drop. Pure functions of the page list (`PageMeta[]`), so the
// sidebar's behaviour is tested without a window.
//
// Pages with a `file` are open files, listed apart from the tree.
import type { PageMeta } from "../native/workspace"

/** A row of the tree on screen. */
export interface TreeRow {
  page: PageMeta
  depth: number
  /** It has pages inside (a folder always shows its disclosure). */
  hasChildren: boolean
  expanded: boolean
}

/** The tree's pages, by parent and in order. An item whose container is gone shows at the top. */
export function childrenByParent(pages: readonly PageMeta[]): Map<string | null, PageMeta[]> {
  const inTree = pages.filter((p) => p.file === null)
  const ids = new Set(inTree.map((p) => p.id))
  const map = new Map<string | null, PageMeta[]>()
  for (const p of inTree) {
    const parent = p.parentId !== null && ids.has(p.parentId) ? p.parentId : null
    map.set(parent, [...(map.get(parent) ?? []), p])
  }
  for (const list of map.values()) list.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
  return map
}

/** The rows that show: every item whose containers are all expanded. */
export function visibleRows(pages: readonly PageMeta[], expanded: ReadonlySet<string>): TreeRow[] {
  const byParent = childrenByParent(pages)
  const out: TreeRow[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const page of byParent.get(parent) ?? []) {
      const hasChildren = (byParent.get(page.id)?.length ?? 0) > 0 || page.kind === "folder"
      const open = expanded.has(page.id)
      out.push({ page, depth, hasChildren, expanded: open })
      if (open) walk(page.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

/** Whether `id` is `ancestor` or inside it. */
export function isWithin(pages: readonly PageMeta[], id: string | null, ancestor: string): boolean {
  const byId = new Map(pages.map((p) => [p.id, p]))
  for (let at = id, i = 0; at !== null && i < 256; i++) {
    if (at === ancestor) return true
    at = byId.get(at)?.parentId ?? null
  }
  return false
}

/** `id` and everything under it. */
export function subtreeOf(pages: readonly PageMeta[], id: string): PageMeta[] {
  return pages.filter((p) => isWithin(pages, p.id, id))
}

/** Pages (not folders) under `id`, not counting `id` itself. */
export function descendantCount(pages: readonly PageMeta[], id: string): number {
  return subtreeOf(pages, id).length - 1
}

/** The containers of `id`, outermost first (what to expand to show it). */
export function containersOf(pages: readonly PageMeta[], id: string): string[] {
  const byId = new Map(pages.map((p) => [p.id, p]))
  const out: string[] = []
  for (let at = byId.get(id)?.parentId ?? null, i = 0; at !== null && i < 256; i++) {
    out.unshift(at)
    at = byId.get(at)?.parentId ?? null
  }
  return out
}

/** Starred pages by title. */
export function starred(pages: readonly PageMeta[]): PageMeta[] {
  return pages.filter((p) => p.starred && p.file === null).sort((a, b) => a.title.localeCompare(b.title))
}

/** The tree is too long to scan below this many pages; then Recent only repeats it. */
export const RECENT_FROM = 8
/** How many Recent shows. */
export const RECENT_COUNT = 5

/** The most recently edited pages, once there are enough to need them. */
export function recent(pages: readonly PageMeta[]): PageMeta[] {
  const all = pages.filter((p) => p.kind === "page" && p.file === null)
  return all.length > RECENT_FROM ? [...all].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, RECENT_COUNT) : []
}

/** Open files, by name. */
export function openFiles(pages: readonly PageMeta[]): PageMeta[] {
  return pages.filter((p) => p.file !== null).sort((a, b) => nameOf(a.file).localeCompare(nameOf(b.file)))
}

/** The last part of a path (`/a/b/c.typ` is `c.typ`). */
export function nameOf(path: string | null): string {
  if (path === null) return ""
  const trimmed = path.replace(/[\\/]+$/, "")
  return trimmed.slice(Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\")) + 1) || path
}

/** Where a move puts a page: inside `parentId` (`null`: the top), before `beforeId` or last. */
export interface MoveTarget {
  parentId: string | null
  beforeId?: string
}

/** The sibling after `id` in its container, skipping `skipping` (the item being moved). */
function nextSibling(byParent: Map<string | null, PageMeta[]>, page: PageMeta, skipping: string): string | undefined {
  const list = (byParent.get(page.parentId) ?? []).filter((p) => p.id !== skipping)
  return list[list.findIndex((p) => p.id === page.id) + 1]?.id
}

export type MoveStep = "up" | "down" | "out"

/** The row menu's Move commands; `null` when the page can't go that way. */
export function stepTarget(pages: readonly PageMeta[], id: string, step: MoveStep): MoveTarget | null {
  const byParent = childrenByParent(pages)
  const node = pages.find((p) => p.id === id)
  if (!node) return null
  const list = byParent.get(node.parentId) ?? []
  const index = list.findIndex((p) => p.id === id)
  if (step === "up") return index > 0 ? { parentId: node.parentId, beforeId: list[index - 1]!.id } : null
  if (step === "down") return index >= 0 && index < list.length - 1 ? { parentId: node.parentId, beforeId: list[index + 2]?.id } : null
  const parent = node.parentId === null ? undefined : pages.find((p) => p.id === node.parentId)
  if (!parent) return null
  return { parentId: parent.parentId, beforeId: nextSibling(byParent, parent, id) }
}

/** What the row menu offers a page: which Move commands apply. */
export function moveSteps(pages: readonly PageMeta[], id: string): MoveStep[] {
  return (["up", "down", "out"] as const).filter((step) => stepTarget(pages, id, step) !== null)
}

/** A place a drag would drop: before or after a row, inside it, or at the end of the top level. */
export type Spot = { target: string; where: "before" | "after" | "inside" } | { target: null; where: "end" }

/**
 * The drop spot for a pointer `y` points from the top of the tree's first row,
 * rows `rowHeight` tall: above the first row is the end of the top level (the
 * "Pages" heading), the top quarter of a row is before it, the bottom quarter
 * after it, the middle inside it. `undefined` where nothing may drop: inside
 * the item being moved and the slot it already has.
 */
export function spotAt(pages: readonly PageMeta[], rows: readonly TreeRow[], moving: string, y: number, rowHeight: number): Spot | undefined {
  if (y < 0) return { target: null, where: "end" }
  if (rows.length === 0) return undefined
  const index = Math.min(rows.length - 1, Math.floor(y / rowHeight))
  const row = rows[index]!
  if (isWithin(pages, row.page.id, moving)) return undefined
  const at = y >= rows.length * rowHeight ? 1 : (y - index * rowHeight) / rowHeight
  const where = at < 0.25 ? "before" : at > 0.75 ? "after" : "inside"
  const byParent = childrenByParent(pages)
  const node = pages.find((p) => p.id === moving)
  const target = row.page
  // Dropping into the slot the page already has is no move.
  if (where === "before" && node && nextSibling(byParent, node, "") === target.id && node.parentId === target.parentId) return undefined
  if (where === "after" && node && nextSibling(byParent, target, "") === moving) return undefined
  if (where === "inside" && node?.parentId === target.id) return undefined
  return { target: target.id, where }
}

/** The move a drop at `spot` makes, and the container to open so the page shows. */
export function dropMove(pages: readonly PageMeta[], moving: string, spot: Spot): (MoveTarget & { reveal?: string }) | null {
  if (spot.target === null) return { parentId: null }
  const byParent = childrenByParent(pages)
  const target = pages.find((p) => p.id === spot.target)
  if (!target) return null
  if (spot.where === "inside") return { parentId: target.id, reveal: target.id }
  if (spot.where === "before") return { parentId: target.parentId, beforeId: target.id }
  return { parentId: target.parentId, beforeId: nextSibling(byParent, target, moving) }
}

/** A tree row is this tall (`NavRow`'s `h-7`): a drag turns a pointer position into a row by it. */
export const ROW_HEIGHT = 28
