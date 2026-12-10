// The heading the reader is at, for the Contents tab's mark (the web app's
// `useHeadingSpy.ts`, as a pure function): the last heading that has reached
// the middle of the editor's viewport; the first at the very top; and at the
// very bottom the last heading on screen, since the final ones can't reach
// the middle. A heading chosen in the list stays the current one until the
// reader scrolls on their own (`pin`, in the rail).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { BlockPlace, EditorScroll } from "./editor-bridge"
import { entryKey, type OutlineEntry } from "./outline"

/**
 * The key of the heading at `scroll`, or `null` without headings. A heading's
 * top is that of the top-level block holding it (`places`, by first path index).
 */
export function activeHeading(entries: readonly OutlineEntry[], places: readonly BlockPlace[], scroll: EditorScroll): string | null {
  const first = entries[0]
  if (!first) return null
  const top = (entry: OutlineEntry): number | undefined => {
    const place = places.find((p) => p.path[0] === entry.path[0])
    return place ? place.top - scroll.offset : undefined
  }
  const line = scroll.viewport / 2
  const atEnd = scroll.offset > 0 && scroll.offset + scroll.viewport >= scroll.content - 2
  let current = first
  // At the very top you're at the first heading, wherever the rest lies.
  if (scroll.offset > 0) {
    for (const entry of entries) {
      const at = top(entry)
      if (at === undefined) continue
      if (at > (atEnd ? scroll.viewport : line)) break
      current = entry
    }
  }
  return entryKey(current)
}
