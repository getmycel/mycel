// The questions the sidebar asks before it does something it can't take back,
// in the platform's own alert (`AlertDialog`): its default button is the safe
// one, and Escape keeps what is there.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { AlertDialog } from "nsh/base"
import type { PageMeta } from "../native/workspace"

/** Deleting page or folder `page` (with `inside` items in it): `true` when the user agrees. */
export async function confirmDelete(page: PageMeta, inside: number): Promise<boolean> {
  const folder = page.kind === "folder"
  const name = `“${page.title || "Untitled"}”`
  const within = inside > 0 ? ` and the ${inside} ${inside === 1 ? "item" : "items"} inside it` : ""
  const { action } = await AlertDialog.show({
    title: folder ? "Delete this folder?" : "Delete this page?",
    description: `${name}${within} will be removed from this device.`,
    actions: [
      { id: "keep", label: folder ? "Keep folder" : "Keep page", role: "cancel" },
      { id: "delete", label: folder ? "Delete folder" : "Delete page", role: "destructive" },
    ],
  })
  return action === "delete"
}

/** Deleting workspace `name` with its `pages`. */
export async function confirmDeleteWorkspace(name: string, pages: number): Promise<boolean> {
  const { action } = await AlertDialog.show({
    title: "Delete this workspace?",
    description: `“${name}” and its ${pages} ${pages === 1 ? "page" : "pages"} will be removed from this device. This can't be undone.`,
    actions: [
      { id: "keep", label: "Keep workspace", role: "cancel" },
      { id: "delete", label: "Delete workspace", role: "destructive" },
    ],
  })
  return action === "delete"
}

/** Closing open file `name` with changes that aren't saved. */
export async function askClose(name: string): Promise<"save" | "discard" | "cancel"> {
  const { action } = await AlertDialog.show({
    title: "Close file",
    description: `${name} has changes that aren't saved. Save them before closing?`,
    actions: [
      { id: "cancel", label: "Cancel", role: "cancel" },
      { id: "discard", label: "Don't save", role: "destructive" },
      { id: "save", label: "Save" },
    ],
  })
  return action === "save" ? "save" : action === "discard" ? "discard" : "cancel"
}

/** Saving a folder project's `names`, files changed on disk since Mycel last read or wrote them: `true` to overwrite. */
export async function confirmOverwrite(names: readonly string[]): Promise<boolean> {
  const list = names.join(", ")
  const { action } = await AlertDialog.show({
    title: "Files changed on disk",
    description:
      names.length === 1
        ? `${list} changed on disk since Mycel last saved it. Overwrite it with this page's version?`
        : `${names.length} files changed on disk since Mycel last saved them: ${list}. Overwrite them with this page's versions?`,
    actions: [
      { id: "keep", label: "Keep theirs", role: "cancel" },
      { id: "overwrite", label: "Overwrite", role: "destructive" },
    ],
  })
  return action === "overwrite"
}

/** Save As on workspace page `title`: it leaves the workspace for a file. `true` to go on. */
export async function confirmSaveAsFile(title: string): Promise<boolean> {
  const { action } = await AlertDialog.show({
    title: "Save as file",
    description:
      `“${title}” will be saved as a file and leave the workspace: it is listed under Open files, and Ctrl+S saves ` +
      "it to the file. To keep it in the workspace instead, use Export .mycel.",
    actions: [
      { id: "cancel", label: "Cancel", role: "cancel" },
      { id: "save", label: "Save as file" },
    ],
  })
  return action === "save"
}
