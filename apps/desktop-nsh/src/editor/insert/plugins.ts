// The block menu's plugin commands: the plugins Mycel ships and the ones the
// user installed, loaded once and again when the library changes. What Rust
// doesn't have yet (installed plugins, the change notice) leaves its part out.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { builtinPlugins } from "../../native/engine"
import { installedPlugins, onLibraryChanged } from "../../native/library"
import type { SlashItem } from "../slash"
import { pluginCommandItem } from "./items"

let items: readonly SlashItem[] = []
let started = false

async function load(): Promise<void> {
  const next: SlashItem[] = []
  const seen = new Set<string>()
  const add = (spec: string, commands: readonly Parameters<typeof pluginCommandItem>[1][]) => {
    for (const command of commands) {
      const item = pluginCommandItem(spec, command)
      if (!seen.has(item.id)) {
        seen.add(item.id)
        next.push(item)
      }
    }
  }
  try {
    for (const plugin of await builtinPlugins()) add(plugin.spec, plugin.commands)
  } catch (error) {
    console.warn("couldn't list the built-in plugins:", error)
  }
  try {
    for (const plugin of await installedPlugins()) add(plugin.spec, plugin.commands)
  } catch {
    // Not in Rust yet: only the built-in ones.
  }
  items = next
}

/** The plugin commands now (loading them the first time asked). */
export function pluginItems(): readonly SlashItem[] {
  if (!started) {
    started = true
    void load()
    try {
      onLibraryChanged(() => void load())
    } catch {
      // No change notice yet: the list stays as loaded.
    }
  }
  return items
}
