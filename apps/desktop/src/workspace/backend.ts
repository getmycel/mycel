// What the sidebar asks of the workspace and of the files and folders on this
// device, as one object of the facade's own functions (`src/native/`), so the
// UI and its tests can swap it: the headless tests give it an in-memory
// workspace (`memory.ts`), and the app uses the facade, whose stubs reject
// with `NotNative` until Rust has them (the store turns those into a quiet
// message).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import * as files from "../native/files"
import * as project from "../native/project"
import * as sync from "../native/sync"
import * as workspace from "../native/workspace"
import { isNotNative } from "../native/not-native"

/** The calls the workspace's sidebar, switcher and dialogs make. */
export interface WorkspaceBackend {
  // Workspaces
  listWorkspaces: typeof workspace.listWorkspaces
  currentWorkspace: typeof workspace.currentWorkspace
  createWorkspace: typeof workspace.createWorkspace
  renameWorkspace: typeof workspace.renameWorkspace
  switchWorkspace: typeof workspace.switchWorkspace
  /** Makes a workspace here that syncs one another device syncs, and opens it. */
  joinWorkspace: typeof sync.joinWorkspace
  deleteWorkspace: typeof workspace.deleteWorkspace
  workspaceSettings: typeof workspace.workspaceSettings
  setWorkspaceSettings: typeof workspace.setWorkspaceSettings
  // The page index
  listPages: typeof workspace.listPages
  createPage: typeof workspace.createPage
  renamePage: typeof workspace.renamePage
  followContent: typeof workspace.followContent
  movePage: typeof workspace.movePage
  setStarred: typeof workspace.setStarred
  deletePage: typeof workspace.deletePage
  /** Never throws: without change notifications the store reads the index after its own writes. */
  onPagesChanged(listener: () => void): () => void
  // Files on disk
  linkPage: typeof files.linkPage
  closeFile: typeof files.closeFile
  revealInFolder: typeof files.revealInFolder
  copyIntoWorkspace: typeof files.copyIntoWorkspace
  renameFile: typeof files.renameFile
  importDialog: typeof files.importDialog
  importPage: typeof workspace.importPage
  convertDocument: typeof files.convertDocument
  readDroppedFiles: typeof files.readDroppedFiles
  openRecent: typeof files.openRecent
  checkFile: typeof files.checkFile
  // Local folders
  localFolders: typeof project.localFolders
  addLocalFolder: typeof project.addLocalFolder
  removeLocalFolder: typeof project.removeLocalFolder
  pickFolder: typeof project.pickFolder
  scanFolder: typeof project.scanFolder
  openFolderProject: typeof project.openFolderProject
  readProjectFile: typeof project.readProjectFile
}

/** The facade, with its listener stub that throws made quiet. */
export const nativeBackend: WorkspaceBackend = {
  listWorkspaces: workspace.listWorkspaces,
  currentWorkspace: workspace.currentWorkspace,
  createWorkspace: workspace.createWorkspace,
  renameWorkspace: workspace.renameWorkspace,
  switchWorkspace: workspace.switchWorkspace,
  joinWorkspace: sync.joinWorkspace,
  deleteWorkspace: workspace.deleteWorkspace,
  workspaceSettings: workspace.workspaceSettings,
  setWorkspaceSettings: workspace.setWorkspaceSettings,
  // The store's one list holds the tree and the open-file pages ("Open files"): Rust lists them
  // apart. Without the second, an open file's page had no `file` in the store, so its header said
  // "Untitled" and Save asked where to save. Open files failing to list leaves the tree listed.
  listPages: async () => {
    const opened = files.openedPages().catch((error: unknown) => {
      console.warn("couldn't list the open files:", error)
      return []
    })
    const tree = await workspace.listPages()
    return [...tree, ...(await opened)]
  },
  createPage: workspace.createPage,
  renamePage: workspace.renamePage,
  followContent: workspace.followContent,
  movePage: workspace.movePage,
  setStarred: workspace.setStarred,
  deletePage: workspace.deletePage,
  onPagesChanged(listener) {
    try {
      return workspace.onPagesChanged(listener)
    } catch (error) {
      if (!isNotNative(error)) console.warn("couldn't watch the page index:", error)
      return () => {}
    }
  },
  linkPage: files.linkPage,
  closeFile: files.closeFile,
  revealInFolder: files.revealInFolder,
  copyIntoWorkspace: files.copyIntoWorkspace,
  renameFile: files.renameFile,
  importDialog: files.importDialog,
  importPage: workspace.importPage,
  convertDocument: files.convertDocument,
  readDroppedFiles: files.readDroppedFiles,
  openRecent: files.openRecent,
  checkFile: files.checkFile,
  localFolders: project.localFolders,
  addLocalFolder: project.addLocalFolder,
  removeLocalFolder: project.removeLocalFolder,
  pickFolder: project.pickFolder,
  scanFolder: project.scanFolder,
  openFolderProject: project.openFolderProject,
  readProjectFile: project.readProjectFile,
}
