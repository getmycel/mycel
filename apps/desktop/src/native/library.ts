// What pages build on: the samples Mycel ships, Typst Universe's template
// gallery, the workspace's library (its own packages as `@local/…` and font
// files), installed plugins, the hosts documents may fetch from, and the
// packages kept on disk.
//
// Library packages, fonts, plugins and granted hosts belong to the open
// workspace (kept in its index, as main keeps them); Rust loads the packages
// and fonts into every engine and checks every `request()` against the hosts.
import { Storage } from "nsh"
import { Library, Samples, type InstalledPlugin as NativePlugin, type LibraryPackage as NativePackage } from "mycel-native"
import { toManifest, type PluginManifest } from "./engine"

// ---------------------------------------------------------------------------
// Types (copied from `@mycel/engine` and `@mycel/store`)
// ---------------------------------------------------------------------------

/** A template in the gallery. */
export interface TemplateEntry {
  name: string
  version: string
  /** `@preview/name:version`. */
  spec: string
  description: string
  keywords: string[]
  categories: string[]
  /** A small preview image of the starter, when the package has one. */
  thumbnailUrl: string | null
}

/** The gallery's templates, and where they came from. */
export interface TemplateCatalog {
  templates: TemplateEntry[]
  /** Set when the network failed and this is the copy saved then (ms since the epoch). */
  savedAt?: number
  /** Why there are no templates (offline with no saved copy). */
  error?: string
}

/** A Typst package in the workspace's library, usable as `@local/name:version` in every page. */
export interface LibraryPackage {
  /** `@local/name:version`. */
  spec: string
  name: string
  version: string
  description: string
  /** The template thumbnail as a PNG `data:` URI, if the package has one (main: an asset key). */
  thumbnail: string | null
  /** Whether it has a `[template]` section, so a page can start from it. */
  isTemplate: boolean
  /** Milliseconds since the epoch. */
  addedAt: number
}

/** A font file in the workspace's library, loaded for every page. */
export interface LibraryFont {
  /** Asset key of the font file. */
  key: string
  /** The file name it was added as, e.g. `Aptos-Bold.ttf`. */
  fileName: string
  /** The families it holds (lowercase), as Typst names them. */
  families: string[]
  addedAt: number
}

/** A plugin the user installed in the workspace (built-in plugins aren't listed). */
export interface InstalledPlugin {
  spec: string
  description: string | null
  /** Hosts the user granted it at install time (its `permissions.http`). */
  hosts: string[]
  commands: PluginManifest["commands"]
  /** Milliseconds since the epoch. */
  installedAt: number
}

/** A package kept on disk, so it survives a restart. */
export interface CachedPackage {
  /** `@preview/x:1.0.0`. */
  spec: string
  /** Its archive's size in bytes. */
  size: number
}

// ---------------------------------------------------------------------------
// Samples
// ---------------------------------------------------------------------------

/** The names of the documents Mycel ships (`sample.typ`, …), the starter first. */
export async function sampleNames(): Promise<string[]> {
  return Samples.names()
}

/** Shipped document `name`'s Typst source. */
export async function sampleSource(name: string): Promise<string> {
  return Samples.source(name)
}

// ---------------------------------------------------------------------------
// Typst Universe's templates
// ---------------------------------------------------------------------------

/** Typst Universe's package index (about 2.5 MB of JSON). */
export const UNIVERSE_INDEX_URL = "https://packages.typst.org/preview/index.json"

const CATALOG_KEY = "mycel:template-catalog"

function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number)
  const pb = b.split(".").map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

/** The templates in a Universe index: the newest version of every package with a `[template]`, by name. */
export function parseTemplateCatalog(index: readonly unknown[]): TemplateEntry[] {
  type Raw = {
    name?: unknown
    version?: unknown
    description?: unknown
    keywords?: unknown
    categories?: unknown
    template?: { thumbnail?: unknown } | null
  }
  const latest = new Map<string, Raw & { name: string; version: string }>()
  for (const item of index as Raw[]) {
    if (!item?.template || typeof item.name !== "string" || typeof item.version !== "string") continue
    const seen = latest.get(item.name)
    if (!seen || compareVersions(item.version, seen.version) > 0) {
      latest.set(item.name, item as Raw & { name: string; version: string })
    }
  }
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [])
  return [...latest.values()]
    .map((p) => ({
      name: p.name,
      version: p.version,
      spec: `@preview/${p.name}:${p.version}`,
      description: typeof p.description === "string" ? p.description : "",
      keywords: strings(p.keywords),
      categories: strings(p.categories),
      thumbnailUrl: p.template?.thumbnail
        ? `https://packages.typst.org/preview/thumbnails/${p.name}-${p.version}-small.webp`
        : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

async function savedCatalog(): Promise<{ templates: TemplateEntry[]; savedAt: number } | undefined> {
  const raw = await Storage.getItem(CATALOG_KEY).catch(() => null)
  if (raw === null) return undefined
  try {
    const saved = JSON.parse(raw) as { templates?: unknown; savedAt?: unknown }
    if (Array.isArray(saved.templates) && typeof saved.savedAt === "number") {
      return { templates: saved.templates as TemplateEntry[], savedAt: saved.savedAt }
    }
  } catch {
    // A broken copy counts as none.
  }
  return undefined
}

/**
 * Universe's templates, from the network (the parsed list is saved in the
 * app's storage); offline, the copy saved last time with its `savedAt`.
 */
export async function templateCatalog(): Promise<TemplateCatalog> {
  try {
    const response = await fetch(UNIVERSE_INDEX_URL)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const index: unknown = await response.json()
    if (!Array.isArray(index)) throw new Error("the package index isn't a list")
    const templates = parseTemplateCatalog(index)
    await Storage.setItem(CATALOG_KEY, JSON.stringify({ templates, savedAt: Date.now() })).catch((error: unknown) =>
      console.warn(`the template list couldn't be saved: ${String(error)}`),
    )
    return { templates }
  } catch (error) {
    const copy = await savedCatalog()
    if (copy) return copy
    return { templates: [], error: `the template list couldn't be loaded (${String(error)}) and none was saved before` }
  }
}

// ---------------------------------------------------------------------------
// The workspace's library
// ---------------------------------------------------------------------------

/** The library's packages, by name, then the newest version first. */
export function libraryPackages(): Promise<LibraryPackage[]> {
  return Library.packages().then((packages) => packages.map(toLibraryPackage))
}

/**
 * Adds a package to the library from `fileName` (a `.zip` or `.tar.gz` of a
 * folder with a `typst.toml`, or a folder's files); resolves it. Rejects when
 * it isn't a package, saying why. Replaces one of the same spec.
 */
export function addLibraryPackage(fileName: string, data: Uint8Array): Promise<LibraryPackage> {
  return Library.addPackage(fileName, data).then(toLibraryPackage)
}

/** Takes package `spec` out of the library. */
export function removeLibraryPackage(spec: string): Promise<void> {
  return Library.removePackage(spec)
}

/** The library's fonts. */
export function libraryFonts(): Promise<LibraryFont[]> {
  return Library.fonts()
}

/** Adds font file `fileName` (`.ttf`, `.otf`, `.ttc`, `.otc`) to the library; rejects when Typst can't read it. */
export function addLibraryFont(fileName: string, data: Uint8Array): Promise<LibraryFont> {
  return Library.addFont(fileName, data)
}

/** Takes font `key` out of the library (engines keep it until the app restarts). */
export function removeLibraryFont(key: string): Promise<void> {
  return Library.removeFont(key)
}

/**
 * Calls `listener` whenever the library, the installed plugins or the granted
 * hosts change, until the returned function is called.
 */
export function onLibraryChanged(listener: () => void): () => void {
  return Library.on("change", listener)
}

// ---------------------------------------------------------------------------
// Plugins and hosts
// ---------------------------------------------------------------------------

/** The plugins installed in the workspace. */
export function installedPlugins(): Promise<InstalledPlugin[]> {
  return Library.plugins().then((plugins) => plugins.map(toInstalledPlugin))
}

/** Installs the plugin `manifest` describes (from `engine.pluginManifest`), granting its `permissions.http` hosts. */
export function installPlugin(manifest: PluginManifest): Promise<InstalledPlugin> {
  return Library.installPlugin(manifest.spec).then(toInstalledPlugin)
}

/** Uninstalls plugin `spec`, with the hosts it was granted. */
export function removePlugin(spec: string): Promise<void> {
  return Library.removePlugin(spec)
}

/** The hosts the user allowed documents to fetch from (not the plugins'), sorted. */
export function allowedHosts(): Promise<string[]> {
  return Library.allowedHosts()
}

/** Allows documents in the workspace to fetch from `host` (from `Compiled.blocked`). */
export function allowHost(host: string): Promise<void> {
  return Library.allowHost(host)
}

/** Takes `host` off the allowed hosts. */
export function forgetHost(host: string): Promise<void> {
  return Library.forgetHost(host)
}

// ---------------------------------------------------------------------------
// Packages on disk
// ---------------------------------------------------------------------------

/** The Universe packages kept on disk. */
export function cachedPackages(): Promise<CachedPackage[]> {
  return Library.cachedPackages().then((packages) => packages.map((p) => ({ spec: p.spec, size: p.size })))
}

/** Deletes the packages kept on disk (they are downloaded again when used). */
export function clearPackageCache(): Promise<void> {
  return Library.clearPackageCache()
}

/**
 * Shows the system's folder dialog and adds the Typst package in the folder
 * (a `typst.toml` and its files) to the library, as `addLibraryPackage` adds
 * an archive; `null` when the user cancelled. Rejects when the folder isn't a
 * package, saying why.
 */
export function addLibraryFolder(): Promise<LibraryPackage | null> {
  return Library.addFolder().then((pkg) => (pkg ? toLibraryPackage(pkg) : null))
}

/** An installed plugin as Rust gives it, in the facade's shape. */
function toInstalledPlugin(plugin: NativePlugin): InstalledPlugin {
  return {
    spec: plugin.spec,
    description: plugin.description ?? null,
    hosts: [...plugin.hosts],
    commands: toManifest({ spec: plugin.spec, http: [], commands: plugin.commands }).commands,
    installedAt: plugin.installedAt,
  }
}

/** A library package as Rust gives it, in the facade's shape. */
function toLibraryPackage(pkg: NativePackage): LibraryPackage {
  return {
    spec: pkg.spec,
    name: pkg.name,
    version: pkg.version,
    description: pkg.description,
    thumbnail: pkg.thumbnail ?? null,
    isTemplate: pkg.isTemplate,
    addedAt: pkg.addedAt,
  }
}
