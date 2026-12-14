// What the Library dialog and the template gallery show, and what they do to
// it: the workspace's own packages (`@local/…`, its templates), its fonts, its
// plugins (and the built-in ones), the hosts documents may fetch from, and
// Typst Universe's template catalog. One state for the window; every call goes
// through the native facade (`native/library.ts`), which rejects with
// `NotNative` where Rust has no answer yet: a list then reads as empty and
// says it isn't available, rather than the dialog failing.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { cleanup } from "nsh"
import { shallowRef } from "nsh-vue"
import type { PluginManifest } from "../native/engine"
import { builtinPlugins, pluginManifest } from "../native/engine"
import {
  addLibraryFont,
  addLibraryFolder,
  addLibraryPackage,
  allowHost,
  allowedHosts,
  forgetHost,
  installPlugin,
  installedPlugins,
  libraryFonts,
  libraryPackages,
  onLibraryChanged,
  removeLibraryFont,
  removeLibraryPackage,
  removePlugin,
  templateCatalog,
  type InstalledPlugin,
  type LibraryFont,
  type LibraryPackage,
  type TemplateCatalog,
} from "../native/library"
import { isNotNative } from "../native/not-native"

/** The tabs of the Library, in order. */
export type LibraryTab = "templates" | "fonts" | "plugins"

/** An outcome shown in a panel: what happened, and whether it went wrong. */
export interface Status {
  text: string
  error: boolean
}

const packages = shallowRef<readonly LibraryPackage[]>([])
const fonts = shallowRef<readonly LibraryFont[]>([])
const installed = shallowRef<readonly InstalledPlugin[]>([])
const builtin = shallowRef<readonly PluginManifest[]>([])
const hosts = shallowRef<readonly string[]>([])
const catalog = shallowRef<TemplateCatalog | null>(null)
const catalogLoading = shallowRef(false)
/** Whether Rust can't keep a library yet (the lists are then empty and the panels say so). */
const unavailable = shallowRef(false)
const tab = shallowRef<LibraryTab>("templates")
/** The families the open page asks for that no font provides (the preview's compile says). */
const missing = shallowRef<readonly string[]>([])
/** Hosts a page tried to fetch from that nothing allows: asked about once each. */
const blocked = shallowRef<readonly string[]>([])

export const libraryPackagesNow = (): readonly LibraryPackage[] => packages.value
export const libraryFontsNow = (): readonly LibraryFont[] => fonts.value
/**
 * What a compile can find in the library, as one string that changes only when that does
 * (each refresh makes new lists): its fonts' keys and its packages' specs.
 */
export const libraryContents = (): string =>
  [...fonts.value.map((font) => font.key), ...packages.value.map((pkg) => pkg.spec)].join("\n")
export const installedPluginsNow = (): readonly InstalledPlugin[] => installed.value
export const builtinPluginsNow = (): readonly PluginManifest[] => builtin.value
export const allowedHostsNow = (): readonly string[] => hosts.value
export const catalogNow = (): TemplateCatalog | null => catalog.value
export const catalogIsLoading = (): boolean => catalogLoading.value
export const libraryUnavailable = (): boolean => unavailable.value
/** The tab the Library opens on: the one used last. */
export const libraryTab = (): LibraryTab => tab.value
export const setLibraryTab = (next: LibraryTab): void => {
  tab.value = next
}
export const missingFontsNow = (): readonly string[] => missing.value
/** The families the open page names that no loaded font provides: the preview's lane says. */
export const setMissingFonts = (families: readonly string[]): void => {
  missing.value = families
}
export const blockedHostsNow = (): readonly string[] => blocked.value
/** The hosts the last compile refused to fetch from (`Compiled.blocked`), less those allowed. */
export const setBlockedHosts = (list: readonly string[]): void => {
  blocked.value = list
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Runs `read`; `fallback` when Rust doesn't answer yet (and the library is then marked unavailable). */
async function readOr<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read()
  } catch (error) {
    if (isNotNative(error)) {
      unavailable.value = true
      return fallback
    }
    console.warn(`the library couldn't be read: ${message(error)}`)
    return fallback
  }
}

/** Reads the library, the plugins and the allowed hosts again. */
export async function refreshLibrary(): Promise<void> {
  const [pkgs, fts, plugins, builtins, allowed] = await Promise.all([
    readOr(libraryPackages, []),
    readOr(libraryFonts, []),
    readOr(installedPlugins, []),
    readOr(builtinPlugins, []),
    readOr(allowedHosts, []),
  ])
  packages.value = pkgs
  fonts.value = fts
  installed.value = plugins
  builtin.value = builtins
  hosts.value = allowed
  blocked.value = blocked.value.filter((host) => !allowed.includes(host))
}

/** Reads the library now and again whenever it changes; call once, in the window's component. */
export function startLibrary(): void {
  void refreshLibrary()
  try {
    cleanup(onLibraryChanged(() => void refreshLibrary()))
  } catch (error) {
    // Rust can't tell yet: the dialog refreshes itself after each of its own changes.
    if (!isNotNative(error)) console.warn(`the library can't be watched: ${message(error)}`)
  }
}

/** Typst Universe's templates: loaded when the gallery opens, again after a failure or from the offline copy. */
export async function loadCatalog(): Promise<void> {
  if (catalogLoading.value || (catalog.value && !catalog.value.error && catalog.value.savedAt === undefined)) return
  catalogLoading.value = true
  try {
    catalog.value = await templateCatalog()
  } finally {
    catalogLoading.value = false
  }
}

// ---------------------------------------------------------------------------
// What the panels do (each resolves with the message to show)
// ---------------------------------------------------------------------------

/** Adds the package in archive `fileName` (`.zip`, `.tar.gz`). */
export async function uploadPackage(fileName: string, data: Uint8Array): Promise<string> {
  const pkg = await addLibraryPackage(fileName, data)
  await refreshLibrary()
  return `Added ${pkg.name} ${pkg.version}${pkg.isTemplate ? ". It is in New from template now" : ""}.`
}

/** Asks for a folder and adds the package in it; `null` when the user cancelled. */
export async function uploadPackageFolder(): Promise<string | null> {
  const pkg = await addLibraryFolder()
  if (!pkg) return null
  await refreshLibrary()
  return `Added ${pkg.name} ${pkg.version}${pkg.isTemplate ? ". It is in New from template now" : ""}.`
}

/** Takes package `spec` out of the library. */
export async function removePackage(spec: string): Promise<void> {
  await removeLibraryPackage(spec)
  await refreshLibrary()
}

/** Adds font files; resolves with how many it took. Files that aren't fonts are left out. */
export async function uploadFonts(files: readonly { name: string; data: Uint8Array }[]): Promise<string> {
  let added = 0
  const failed: string[] = []
  for (const file of files) {
    if (!/\.(ttf|otf|ttc|otc)$/i.test(file.name)) {
      failed.push(file.name)
      continue
    }
    try {
      await addLibraryFont(file.name, file.data)
      added++
    } catch (error) {
      failed.push(`${file.name} (${message(error)})`)
    }
  }
  await refreshLibrary()
  if (added === 0 && failed.length) throw new Error(`${failed.join(", ")} isn't a font Typst can read.`)
  const extra = failed.length ? ` Left out: ${failed.join(", ")}.` : ""
  return `Added ${added} ${added === 1 ? "font" : "fonts"}.${extra}`
}

/** Takes font `key` out of the library. */
export async function removeFont(key: string): Promise<void> {
  await removeLibraryFont(key)
  await refreshLibrary()
}

/** Reads package `spec`'s plugin manifest, for the review before it is installed. */
export const inspectPlugin = (spec: string): Promise<PluginManifest> => pluginManifest(spec)

/** Installs the plugin `manifest` describes, with the hosts it asks for. */
export async function installReviewedPlugin(manifest: PluginManifest): Promise<void> {
  await installPlugin(manifest)
  await refreshLibrary()
}

/** Uninstalls plugin `spec`. */
export async function uninstallPlugin(spec: string): Promise<void> {
  await removePlugin(spec)
  await refreshLibrary()
}

/** Allows documents to fetch from `host`. */
export async function allowSite(host: string): Promise<void> {
  await allowHost(host)
  await refreshLibrary()
}

/** Stops allowing `host`. */
export async function stopAllowingSite(host: string): Promise<void> {
  await forgetHost(host)
  await refreshLibrary()
}

/** A package spec as the plugin form takes it: `@preview/name:0.1.0` or `@local/name:0.1.0`. */
export const PLUGIN_SPEC = /^@[a-z0-9-]+\/[a-z0-9-]+:\d+\.\d+\.\d+$/i

/** The library packages (`@local/…`) that aren't templates and aren't installed as plugins: offered as a shortcut. */
export function pluginChoices(): string[] {
  const have = new Set(installed.value.map((p) => p.spec))
  return packages.value.filter((p) => !p.isTemplate && !have.has(p.spec)).map((p) => p.spec)
}
