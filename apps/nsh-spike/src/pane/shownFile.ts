// Which of the page's files a pane shows (main's `useShownFile.ts`): the main
// document (`null`) in the block editor, an included `.typ` chapter in a block
// editor of its own, another text file (a `.bib`, data, a `.typ` the document
// doesn't include) as plain text, or an asset as a preview. The rail's Files
// tab picks one; a new page in the pane shows its main document again.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { shallowRef } from "nsh-vue"
import type { PaneKey } from "../shell/layout"
import type { PageFileEntry } from "./pageFiles"

/** How a pane shows a file. */
export type ShownKind = "main" | "blocks" | "text" | "asset"

const shown = {
  a: shallowRef<string | null>(null),
  b: shallowRef<string | null>(null),
}

/** The file pane `key` shows, `null` for the page's main document. */
export const shownPath = (key: PaneKey): string | null => shown[key].value

/** Shows file `path` in pane `key`, or the main document (`null`). */
export function showFile(key: PaneKey, path: string | null): void {
  shown[key].value = path
}

/** The files `#include "…"` reads in `source`, as written (a path computed in code isn't one). */
export function includedPaths(source: string): string[] {
  const found = new Set<string>()
  for (const line of source.split("\n")) {
    const match = /^\s*#include\s+"([^"\\]+)"/.exec(line)
    if (match?.[1]) found.add(match[1].replace(/^\.?\//, ""))
  }
  return [...found]
}

/**
 * How `path` shows: an included `.typ` as blocks (`includes`: the last
 * compile's, or what the source includes), another text file as text,
 * anything else as an asset; `main` for the main document.
 */
export function shownKind(path: string | null, entries: readonly PageFileEntry[], includes: readonly string[]): ShownKind {
  if (path === null) return "main"
  const entry = entries.find((file) => file.path === path)
  if (entry?.kind !== "source") return "asset"
  return path.toLowerCase().endsWith(".typ") && includes.includes(path) ? "blocks" : "text"
}
