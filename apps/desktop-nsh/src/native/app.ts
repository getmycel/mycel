// The app as a whole: its version, updates, the application menu's commands
// and the settings kept across launches. All of it is NSH's own (no
// `mycel-native`).
//
// The application menu lives in the shell (`src/shell/commands.ts`).
import { appInfo, Storage } from "nsh"
import { Menu } from "nsh/desktop"
import { checkForUpdate, downloadUpdate as downloadAppUpdate, installAndRestart, shellInfo } from "nsh/updater"

// ---------------------------------------------------------------------------
// About
// ---------------------------------------------------------------------------

/** What the About box shows. */
export interface AppVersion {
  name: string
  /** `nsh.json`'s `"version"` the code was built as; `null` without one. */
  version: string | null
  build: number | null
  /** The NSH runtime built into the installed app. */
  nshVersion: string
  /** `nsh run`, `nsh dev`, `nsh test` or a debug build. */
  development: boolean
}

/** The app's name, version, build and runtime. */
export function appVersion(): AppVersion {
  const info = appInfo()
  return {
    name: info.name ?? "Mycel",
    version: info.version,
    build: info.build,
    nshVersion: shellInfo().nshVersion,
    development: info.development,
  }
}

// ---------------------------------------------------------------------------
// Updates
// ---------------------------------------------------------------------------

/** A newer version found by `checkUpdate`. */
export interface AvailableUpdate {
  version: string
  /** Release notes from the update manifest. */
  notes: string | null
  /** Whether `downloadUpdate` and `installUpdate` work here; else send the user to `url`. */
  canInstall: boolean
  url: string
}

/** Asks the update source in `nsh.json` for a newer version; `null` when this is the latest or the app doesn't update (a development run). */
export async function checkUpdate(): Promise<AvailableUpdate | null> {
  const update = await checkForUpdate()
  if (!update) return null
  return { version: update.version, notes: update.notes ?? null, canInstall: update.canInstall, url: update.url }
}

/** Downloads the update `checkUpdate` found, calling `onProgress` with bytes received and the total (when known). */
export function downloadUpdate(onProgress?: (received: number, total: number | null) => void): Promise<void> {
  return downloadAppUpdate(onProgress ? (p) => onProgress(p.received, p.total ?? null) : null)
}

/** Installs the downloaded update and restarts into it; settles only on failure. */
export function installUpdate(): Promise<void> {
  return installAndRestart()
}


const MENU_BAR_KEY = "mycel:menu-bar-hidden"

/** Hides the menu bar until Alt (Windows and Linux; macOS's is the system's), remembered across launches. */
export async function setMenuBarHidden(hidden: boolean): Promise<void> {
  Menu.setMenuBar(hidden ? "autoHide" : "shown")
  await saveSetting(MENU_BAR_KEY, hidden)
}

/** Shows or hides the menu bar as it was left last time; call once at startup. */
export async function restoreMenuBar(): Promise<void> {
  if (await loadSetting(MENU_BAR_KEY, false, (v): v is boolean => typeof v === "boolean")) Menu.setMenuBar("autoHide")
}

// ---------------------------------------------------------------------------
// Settings (the app's storage: per device, across launches, up to 5 MB)
// ---------------------------------------------------------------------------

/** The keys main keeps in `localStorage`, kept the same here. */
export const SETTING_KEYS = {
  theme: "mycel:theme",
  previewFollow: "mycel:preview-follow",
  layout: "mycel:layout",
  editorZoom: "mycel.editorZoom",
  previewZoom: "mycel.previewZoom",
  filesRail: "mycel:files-rail",
  railTab: "mycel:rail-tab",
} as const

/** Setting `key` as JSON; `fallback` when unset, unreadable or rejected by `valid`. */
export async function loadSetting<T>(key: string, fallback: T, valid?: (value: unknown) => value is T): Promise<T> {
  const raw = await Storage.getItem(key)
  if (raw === null) return fallback
  try {
    const value: unknown = JSON.parse(raw)
    if (valid && !valid(value)) return fallback
    return value as T
  } catch {
    return fallback
  }
}

/** Sets `key` to `value` (as JSON); rejects when storage is full. */
export function saveSetting(key: string, value: unknown): Promise<void> {
  return Storage.setItem(key, JSON.stringify(value))
}

/** Removes setting `key`. */
export function removeSetting(key: string): Promise<void> {
  return Storage.removeItem(key)
}

/** Calls `listener` when another window of the app changed the settings, until the returned function is called. */
export function onSettingsChanged(listener: () => void): () => void {
  return Storage.on("change", () => listener())
}
