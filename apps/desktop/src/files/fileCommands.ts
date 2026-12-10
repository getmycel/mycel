// The file commands (Open…, Open Recent, Save, Save As…) of the open document,
// registered with the app's commands, so the File menu, the shortcuts and the
// header's Save button do the same thing. Call in the component that owns the
// document; they go away with it.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { useCommand, useSubmenu } from "../shell/commands"
import type { MenuEntry } from "../ui/types"
import type { Document } from "./document"

const CLEAR_RECENT = "clear-recent"

export function useFileCommands(doc: Document): void {
  useCommand("open", () => doc.open())
  useCommand("save", () => doc.save())
  useCommand("save-as", () => doc.saveAs())
  // `disabled` doesn't keep a submenu shut, so an empty list says so.
  useSubmenu(
    "open-recent",
    (): MenuEntry[] => [
      ...(doc.recent.value.length === 0
        ? [{ id: "no-recent", label: "No Recent Files", disabled: true }]
        : doc.recent.value.map((file) => ({ id: file.path, label: file.label }))),
      { separator: true },
      { id: CLEAR_RECENT, label: "Clear Recent", disabled: doc.recent.value.length === 0 },
    ],
    (id) => {
      if (id === CLEAR_RECENT) doc.clearRecent()
      else void doc.openRecent(id)
    },
  )
}
