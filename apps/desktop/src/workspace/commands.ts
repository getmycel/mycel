// The page commands: New Page (Ctrl+N), New Folder, Star, Delete Page, the
// open-file ones (Close File, Show in Folder, Copy into Workspace), Import… and
// About.
// Registered with the app's commands, so the menu, the palette, the shortcuts
// and the header's star do one thing. They act on the page the window shows
// (`current`); a command with nothing to act on is dimmed.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { appVersion } from "../native/app"
import { useCommand } from "../shell/commands"
import type { WorkspaceStore } from "./store"

export function useWorkspaceCommands(store: WorkspaceStore, current: () => string | null): void {
  const page = () => {
    const id = current()
    return id === null ? undefined : store.get(id)
  }
  const inWorkspace = () => {
    const p = page()
    return p !== undefined && p.file === null
  }
  const isFile = () => page()?.file != null

  useCommand("new-page", () => store.addNode(null, "page"))
  useCommand("new-folder", () => store.addNode(null, "folder"))
  useCommand(
    "star",
    () => {
      const p = page()
      if (p) return store.star(p.id, !p.starred)
    },
    inWorkspace,
    () => page()?.starred === true,
  )
  useCommand("delete", () => store.remove(current()!), inWorkspace)
  useCommand("close-file", () => store.closeFile(current()!), isFile)
  useCommand("show-in-folder", () => store.showInFolder(current()!), isFile)
  useCommand("copy-into-workspace", () => store.copyIntoWorkspace(current()!), isFile)
  useCommand("import", () => store.importDocument())
  useCommand("about", () => {
    const v = appVersion()
    store.say(`Mycel ${v.version ?? "development"}${v.build !== null ? ` (${v.build})` : ""}, a Typst-native workspace.`)
  })
}
