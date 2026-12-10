// Updates of the app (main's `useAppUpdate.ts`): a quiet check shortly after
// start, Help > Check for Updates… on demand, and the update itself: download,
// ask about unsaved changes, install and restart. The sources are NSH's own
// (`native/app.ts`: `checkUpdate`, `downloadUpdate`, `installUpdate`).
//
// The state is one for the window: `UpdateNotice.vue` (the bar under the
// header) and `UpdateDialog.vue` (the manual check's answer) show it.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { cleanup, openUrl } from "nsh"
import { shallowRef } from "nsh-vue"
import { appVersion, checkUpdate, downloadUpdate, installUpdate, type AvailableUpdate } from "../native/app"
import { hideDialog, showDialog } from "./dialogs"
import { notify } from "./toasts"
import { confirmUnsaved } from "./unsaved"

/** Where the update is: found, being downloaded, being installed. */
export type UpdatePhase = "available" | "downloading" | "installing"

/** What the manual check tells the user. */
export type CheckOutcome =
  | { kind: "checking" }
  | { kind: "latest"; version: string }
  | { kind: "failed"; message: string }

const available = shallowRef<AvailableUpdate | null>(null)
const phase = shallowRef<UpdatePhase | null>(null)
const progress = shallowRef<{ received: number; total: number | null } | null>(null)
const outcome = shallowRef<CheckOutcome | null>(null)
/** The notice under the header is set aside until the next check. */
const dismissed = shallowRef(false)

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** The update found and not yet installed (reactive). */
export const foundUpdate = (): AvailableUpdate | null => available.value
/** Where the update is (reactive). */
export const updatePhase = (): UpdatePhase | null => phase.value
/** Bytes received and expected while it downloads (reactive). */
export const downloadProgress = (): { received: number; total: number | null } | null => progress.value
/** What the last manual check found (reactive). */
export const checkOutcome = (): CheckOutcome | null => outcome.value
/** Whether the notice under the header shows: an update was found and not set aside (reactive). */
export const noticeShown = (): boolean => available.value !== null && !dismissed.value

/**
 * Looks for a newer version. A quiet check shows nothing and ignores errors
 * (offline, no release host yet, a development run); a manual one opens the
 * dialog with what it found.
 */
export async function checkForUpdates(manual: boolean): Promise<void> {
  if (phase.value === "downloading" || phase.value === "installing") {
    if (manual) showDialog("update")
    return
  }
  if (manual) {
    outcome.value = { kind: "checking" }
    showDialog("update")
  }
  try {
    const found = await checkUpdate()
    available.value = found
    phase.value = found ? "available" : null
    dismissed.value = false
    if (manual) outcome.value = found ? null : { kind: "latest", version: appVersion().version ?? "" }
  } catch (error) {
    if (manual) outcome.value = { kind: "failed", message: message(error) }
  }
}

/** Downloads the found update, then (after the unsaved-changes question) installs it and restarts. */
export async function installFoundUpdate(): Promise<void> {
  if (phase.value !== "available") return
  const update = available.value
  // Installed from a package manager or under a folder only the system writes: the release page is where it comes from.
  if (update && !update.canInstall) {
    hideDialog("update")
    try {
      await openUrl(update.url)
    } catch (error) {
      notify(`Couldn't open ${update.url}: ${message(error)}`, true)
    }
    return
  }
  try {
    outcome.value = null
    phase.value = "downloading"
    progress.value = { received: 0, total: null }
    await downloadUpdate((received, total) => (progress.value = { received, total }))
    // Asked after the download, right before nothing can be saved any more.
    if (!(await confirmUnsaved("Restart"))) {
      phase.value = "available"
      return
    }
    phase.value = "installing"
    await installUpdate()
  } catch (error) {
    phase.value = "available"
    outcome.value = { kind: "failed", message: `Couldn't update Mycel: ${message(error)}` }
    showDialog("update")
  } finally {
    progress.value = null
  }
}

/** Sets the notice aside until the next check. */
export function later(): void {
  dismissed.value = true
  hideDialog("update")
}

/** The quiet check, `delay` ms after start (10 s: off the startup path); call in the shell's component. */
export function startUpdates(delay = 10_000): void {
  const timer = setTimeout(() => void checkForUpdates(false), delay)
  cleanup(() => clearTimeout(timer))
}

/** `bytes` as a short size ("12.4 MB"). */
export function sizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
