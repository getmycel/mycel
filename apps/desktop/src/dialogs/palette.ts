// The command palette's data (main's `CommandPalette.vue`): the commands that
// can act now and, once something is typed, the workspace's pages. Every word
// typed must appear in a result's label. The pages come from whoever shows
// them (`usePaletteSource`).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { onUnmounted, shallowRef } from "nsh-vue"
import { COMMANDS, paletteCommands, type CommandId } from "../shell/commands"
import type { CommandMenuItem } from "../ui/types"

/** A page the palette can open. */
export interface PalettePage {
  id: string
  title: string
  /** The folders it is in ("Thesis / Drafts"). */
  location?: string
}

interface PageSource {
  pages: () => readonly PalettePage[]
  open: (id: string) => void
}

/** How many pages a query lists at most. */
export const MAX_PAGES = 8

const source = shallowRef<PageSource | null>(null)

/** Gives the palette the pages to list and the way to open one, for as long as the calling component lives. */
export function usePaletteSource(pages: () => readonly PalettePage[], open: (id: string) => void): void {
  const mine: PageSource = { pages, open }
  source.value = mine
  onUnmounted(() => {
    if (source.value === mine) source.value = null
  })
}

/** The pages now (reactive when `pages` reads signals). */
export const palettePages = (): readonly PalettePage[] => source.value?.pages() ?? []

/** Opens page `id` through the source. */
export function openPaletteTarget(id: string): void {
  source.value?.open(id)
}

const words = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean)
const matches = (label: string, wanted: readonly string[]): boolean => {
  const text = label.toLowerCase()
  return wanted.every((word) => text.includes(word))
}

/** A palette row's id says what it is: `c:<command>` or `p:<page>`. */
export type PaletteTarget = { kind: "command"; id: CommandId } | { kind: "page"; id: string }

export function parseTarget(id: string): PaletteTarget | null {
  if (id.startsWith("c:")) return { kind: "command", id: id.slice(2) as CommandId }
  if (id.startsWith("p:")) return { kind: "page", id: id.slice(2) }
  return null
}

/**
 * The rows for `query`: the commands in the palette's order (only those that
 * can act now), then the pages (up to `MAX_PAGES`) when something is typed.
 */
export function paletteItems(
  query: string,
  commands: readonly { id: CommandId; label: string; enabled: boolean }[],
  pages: readonly PalettePage[],
): CommandMenuItem[] {
  const wanted = words(query)
  const rows: CommandMenuItem[] = commands
    .filter((c) => c.enabled && matches(c.label, wanted))
    .map((c) => ({ id: `c:${c.id}`, label: c.label, shortcut: (COMMANDS[c.id] as { keys?: string }).keys }))
  if (wanted.length === 0) return rows
  const found = pages
    .filter((p) => matches(`${p.title || "Untitled"} ${p.location ?? ""}`, wanted))
    .slice(0, MAX_PAGES)
    .map((p): CommandMenuItem => ({ id: `p:${p.id}`, label: p.title || "Untitled", detail: p.location, group: "Pages" }))
  return [...rows, ...found]
}

/** The rows the palette shows for `query` now (reactive in the registry and the pages). */
export const currentItems = (query: string): CommandMenuItem[] => paletteItems(query, paletteCommands.value, palettePages())

/** The part of a workspace index the palette needs: `PageInfo`'s fields. */
export interface IndexEntry {
  id: string
  kind: string
  parentId?: string | null
  title: string
  /** Set for a page that stands for a file on disk; such pages aren't in the tree. */
  file?: string | null
}

/** The workspace's pages for the palette: not folders, not file pages, each with the folders it is in. */
export function palettePagesOf(index: readonly IndexEntry[]): PalettePage[] {
  const byId = new Map(index.map((entry) => [entry.id, entry]))
  const place = (entry: IndexEntry): string => {
    const names: string[] = []
    const seen = new Set<string>()
    for (let at = entry.parentId ? byId.get(entry.parentId) : undefined; at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
      seen.add(at.id)
      names.unshift(at.title || "Untitled")
    }
    return names.join(" / ")
  }
  return index
    .filter((entry) => entry.kind === "page" && !entry.file)
    .map((entry) => ({ id: entry.id, title: entry.title || "Untitled", location: place(entry) || undefined }))
}
