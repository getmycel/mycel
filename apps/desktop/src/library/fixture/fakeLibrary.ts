// A workspace library kept in the test's memory, for `modules` in `libraryDialogs.test.tsx`:
// the headless runner has no data folder, so Rust's `Library` has nowhere to keep one. Every member
// the facade (`native/library.ts`) calls is here; Typst's own calls (`Typst.builtinPlugins`,
// `Typst.pluginManifest`, `Typst.templateStarter`) stay real.
import type { LibraryFont, LibraryPackage } from "mycel-native"

interface Plugin {
  spec: string
  description: string | null
  hosts: string[]
  commands: unknown[]
  installedAt: number
}

export interface FakeLibrary {
  /** The members to hand to `open(…, { modules: { "mycel-native": … } })`. */
  members: Record<string, (...args: any[]) => unknown>
  packages: LibraryPackage[]
  fonts: LibraryFont[]
  plugins: Plugin[]
  hosts: string[]
  /** What `Library.addFolder` answers (the folder the user picks). */
  folder: LibraryPackage | null
  /** The calls made, in order, as `member(first argument)`. */
  calls: string[]
}

export function fakeLibrary(start: Partial<Pick<FakeLibrary, "packages" | "fonts" | "plugins" | "hosts" | "folder">> = {}): FakeLibrary {
  const lib: FakeLibrary = {
    packages: start.packages ?? [],
    fonts: start.fonts ?? [],
    plugins: start.plugins ?? [],
    hosts: start.hosts ?? [],
    folder: start.folder ?? null,
    calls: [],
    members: {},
  }
  const note = (name: string, arg?: unknown) => lib.calls.push(arg === undefined ? name : `${name}(${String(arg)})`)
  lib.members = {
    "Library.packages": async () => lib.packages.map((p) => ({ ...p })),
    "Library.addPackage": async (fileName: string, data: Uint8Array) => {
      note("addPackage", `${fileName}, ${size(data)} bytes`)
      if (fileName === "broken.zip") throw new Error("broken.zip has no typst.toml")
      const name = fileName.replace(/\.(zip|tar\.gz|tgz)$/, "")
      const pkg: LibraryPackage = { spec: `@local/${name}:0.1.0`, name, version: "0.1.0", description: `The ${name} template`, isTemplate: true, addedAt: 1 }
      lib.packages = [...lib.packages.filter((p) => p.spec !== pkg.spec), pkg]
      return pkg
    },
    "Library.addFolder": async () => {
      note("addFolder")
      if (lib.folder) lib.packages = [...lib.packages, lib.folder]
      return lib.folder
    },
    "Library.removePackage": async (spec: string) => {
      note("removePackage", spec)
      lib.packages = lib.packages.filter((p) => p.spec !== spec)
    },
    "Library.fonts": async () => lib.fonts.map((f) => ({ ...f })),
    "Library.addFont": async (fileName: string, data: Uint8Array) => {
      note("addFont", `${fileName}, ${size(data)} bytes`)
      if (size(data) === 0) throw new Error("Typst can't read it")
      const font: LibraryFont = { key: `font-${fileName}`, fileName, families: [fileName.split(".")[0]!.toLowerCase()], addedAt: 1 }
      lib.fonts = [...lib.fonts, font]
      return font
    },
    "Library.removeFont": async (key: string) => {
      note("removeFont", key)
      lib.fonts = lib.fonts.filter((f) => f.key !== key)
    },
    "Library.plugins": async () => lib.plugins.map((p) => ({ ...p })),
    "Library.installPlugin": async (spec: string) => {
      note("installPlugin", spec)
      const plugin: Plugin = { spec, description: null, hosts: ["api.github.com"], commands: [], installedAt: 1 }
      lib.plugins = [...lib.plugins, plugin]
      return plugin
    },
    "Library.removePlugin": async (spec: string) => {
      note("removePlugin", spec)
      lib.plugins = lib.plugins.filter((p) => p.spec !== spec)
    },
    "Library.allowedHosts": async () => [...lib.hosts].sort(),
    "Library.allowHost": async (host: string) => {
      note("allowHost", host)
      if (!lib.hosts.includes(host)) lib.hosts = [...lib.hosts, host]
    },
    "Library.forgetHost": async (host: string) => {
      note("forgetHost", host)
      lib.hosts = lib.hosts.filter((h) => h !== host)
    },
  }
  return lib
}

/** Bytes cross into a stand-in as an object keyed by index, not as a `Uint8Array`. */
const size = (data: Uint8Array): number => Object.keys(data as object).length
