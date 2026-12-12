// Syncing the open workspace through a self-hosted `mycel-server`
// (`mycel-native`'s `Sync`, built on `mycel-sync`).
//
// A device has a key; the server's admin lets it create workspaces
// (`mycel-server allow-device <key>`) or join one (`add-member <workspace>
// <key>`). Turning sync on makes the open workspace a new workspace on the
// server; joining makes a new local workspace from one another device shows.
import { Sync, type SyncStatus } from "mycel-native"

export type { SyncStatus }

/** The open workspace's sync and this device's key. */
export function syncStatus(): Promise<SyncStatus> {
  return Sync.status()
}

/** Starts syncing the open workspace as a new workspace on `server`. */
export function enableSync(server: string): Promise<SyncStatus> {
  return Sync.enable(server)
}

/** Makes a workspace named `name` syncing `workspace` from `server`, and opens it. */
export function joinWorkspace(server: string, workspace: string, name: string): Promise<void> {
  return Sync.join(server, workspace, name)
}

/** Stops syncing the open workspace; its pages stay on this device. */
export function disableSync(): Promise<void> {
  return Sync.disable()
}

/** Calls `listener` when the sync status changes, until the returned function is called. */
export function onSyncStatus(listener: () => void): () => void {
  return Sync.on("status", () => listener())
}

/**
 * Calls `listener` with a page's id when another device changed it, until the
 * returned function is called. An open page should be opened again once the
 * user pauses (`usePages`' `remoteChanged`).
 */
export function onRemotePageChange(listener: (id: string) => void): () => void {
  return Sync.on("page", (id) => listener(id))
}
