// The menus of the sidebar's rows as data, so the ⋯ button, the right-click
// and the tests all read the same list. Ids are what `select` reports.
import type { MenuEntry } from "../ui/types"
import type { PageMeta } from "../native/workspace"
import { moveSteps } from "./tree"

export type RowAction =
  | "page"
  | "folder"
  | "rename"
  | "side"
  | "star"
  | "up"
  | "down"
  | "out"
  | "remove"
  | "open"

/** A tree row's menu: the ⋯ button and the right-click. */
export function rowMenu(pages: readonly PageMeta[], page: PageMeta): MenuEntry[] {
  const isFolder = page.kind === "folder"
  const steps = moveSteps(pages, page.id)
  return [
    { id: "page", label: "New page inside" },
    { id: "folder", label: "New folder inside" },
    { id: "rename", label: "Rename" },
    ...(isFolder ? [] : [{ id: "side", label: "Open to the side" }]),
    { id: "star", label: page.starred ? "Remove from starred" : "Add to starred" },
    ...(steps.includes("up") ? [{ id: "up", label: "Move up" }] : []),
    ...(steps.includes("down") ? [{ id: "down", label: "Move down" }] : []),
    ...(steps.includes("out") ? [{ id: "out", label: "Move out of parent" }] : []),
    { separator: true },
    { id: "remove", label: isFolder ? "Delete folder" : "Delete page", danger: true },
  ]
}

/** The quick menu of a Starred or Recent row (the full one is on its row in the tree). */
export function shortcutMenu(page: PageMeta): MenuEntry[] {
  return [
    { id: "open", label: "Open" },
    ...(page.kind === "folder" ? [] : [{ id: "side", label: "Open to the side" }]),
    { id: "star", label: page.starred ? "Remove from starred" : "Add to starred" },
  ]
}

/** An open file's menu. */
export const fileMenu: readonly MenuEntry[] = [
  { id: "rename", label: "Rename" },
  { id: "show-in-folder", label: "Show in folder" },
  { id: "copy-into-workspace", label: "Copy into workspace" },
  { separator: true },
  { id: "close-file", label: "Close file" },
]

/** A local folder project's menu. */
export const projectMenu: readonly MenuEntry[] = [
  { id: "open", label: "Open" },
  { id: "reveal", label: "Show in folder" },
]


/** What the space switcher offers: the workspaces, then what is on this device. */
export function switcherMenu(input: {
  workspaces: readonly { id: string; name: string }[]
  /** The open workspace's id. */
  current: string | null
  space: string
  hasFiles: boolean
  folders: readonly string[]
  folderName: (path: string) => string
}): MenuEntry[] {
  const { workspaces, current, space } = input
  const own: MenuEntry[] = workspaces.length
    ? workspaces.map((w) => ({ id: `workspace:${w.id}`, label: w.name, checked: w.id === current && space === "mycel" }))
    : [{ id: "space:mycel", label: "Mycel workspace", checked: space === "mycel" }]
  if (workspaces.length) own.push({ id: "new-workspace", label: "New workspace…" }, { id: "join-workspace", label: "Join a synced workspace…" })
  const disk: MenuEntry[] = []
  if (input.hasFiles) disk.push({ id: "space:files", label: "Open files", checked: space === "files" })
  for (const path of input.folders) disk.push({ id: `space:${path}`, label: input.folderName(path), checked: space === path })
  disk.push({ id: "add-folder", label: "Add folder…" })
  const shown = input.folders.includes(space) ? space : null
  return [
    { heading: "Workspaces" },
    ...own,
    { separator: true },
    { heading: "On this device" },
    ...disk,
    ...(shown ? [{ separator: true } as const, { id: "remove-folder", label: `Remove ${input.folderName(shown)} from the sidebar` }] : []),
  ]
}
