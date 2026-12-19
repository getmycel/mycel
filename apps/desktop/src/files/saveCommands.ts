// The window's Save, Save As and Export to folder. Save writes an open file's
// page to its file, and otherwise the document opened on its own (or the
// starter). Save As links the shown page to the file it writes (a workspace
// page leaves for Open files). Export to folder writes the shown page as
// `<name>/main.typ` with its files, in a folder the user picks.
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { computed, onUnmounted } from "nsh-vue"
import { fileStem } from "../dialogs/exports"
import { notify } from "../dialogs/toasts"
import { register } from "../shell/commands"
import { exportToFolder } from "../workspace/exportFolder"
import type { useLinkedFiles } from "../workspace/linked"
import type { Document } from "./document"

/** What the commands act on. */
export interface SaveInputs {
  /** The shown page's id, `null` for none. */
  pageId(): string | null
  /** The path of the file the shown page is linked to, `null` for none. */
  linkedFile(): string | null
  /** Whether the first pane has nothing to show. */
  noPage(): boolean
  /** The shown page's title, as the workspace lists it. */
  titleOf(id: string): string
  /** The shown page's Typst. */
  source(): string
  /** Writes the page's pending edits now. */
  flush(): void
  /** The page's files, for the export. */
  filesOf(id: string): Promise<readonly { path: string; data: Uint8Array }[]>
  linked: Pick<ReturnType<typeof useLinkedFiles>, "save" | "saveAs" | "dirty">
  doc: Pick<Document, "save" | "saveAs" | "dirty" | "path">
}

export function useSaveCommands(inputs: SaveInputs) {
  const { linked, doc } = inputs
  /** The page whose edits Save writes to its file, `null` when Save writes the document. */
  const linkedPage = () => {
    const id = inputs.pageId()
    return id !== null && inputs.linkedFile() !== null ? id : null
  }
  onUnmounted(
    register(
      "save",
      () => {
        const id = linkedPage()
        return id !== null ? linked.save(id) : doc.save()
      },
      () => {
        const id = linkedPage()
        return id !== null ? linked.dirty(id) : !inputs.noPage()
      },
    ),
  )
  onUnmounted(
    register(
      "save-as",
      () => {
        const id = inputs.pageId()
        return id !== null ? linked.saveAs(id) : doc.saveAs()
      },
      () => !inputs.noPage(),
    ),
  )
  onUnmounted(
    register(
      "export-to-folder",
      async () => {
        const id = inputs.pageId()
        if (!id) return
        inputs.flush()
        try {
          const name = fileStem(inputs.titleOf(id) || "Untitled")
          const main = await exportToFolder(name, inputs.source(), await inputs.filesOf(id))
          if (main) notify(`Exported to ${main}`)
        } catch (error) {
          notify(`Couldn't export to the folder: ${error instanceof Error ? error.message : String(error)}`, true)
        }
      },
      () => inputs.pageId() !== null,
    ),
  )
  /** Whether the header's Save button is off: nothing unsaved to write. */
  const saveDisabled = computed(() => {
    const id = linkedPage()
    return id !== null ? !linked.dirty(id) : inputs.noPage() || (!doc.dirty.value && doc.path.value !== null)
  })
  return { saveDisabled }
}
