// Which references belong to which editor. A `@key` chip is drawn by an atom's
// node view, which gets only its extension's options (data, no objects), so
// each editor's atoms are configured with an id that finds its references here.
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { References } from "./controller"

const registry = new Map<string, WeakRef<References>>()
let next = 0

/** Records `refs`; the returned id goes in the atoms' options (`refsId`). */
export function registerRefs(refs: References): string {
  const id = `refs${++next}`
  registry.set(id, new WeakRef(refs))
  return id
}

/** The references registered as `id`, if still alive. */
export const refsById = (id: unknown): References | undefined => (typeof id === "string" ? registry.get(id)?.deref() : undefined)
