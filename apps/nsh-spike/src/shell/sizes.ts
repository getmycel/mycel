// How wide each pane's editor side lays out, in points: what a lane needs to
// decide that a side is narrow (the document rail folds beside one). The pane
// reports it from its layout; nothing else writes it.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { shallowRef } from "nsh-vue"
import type { PaneKey } from "./layout"

const widths = shallowRef<Readonly<Partial<Record<PaneKey, number>>>>({})

/** The editor side of pane `key`, `null` until laid out (reactive). */
export const editorSideWidth = (key: PaneKey): number | null => widths.value[key] ?? null

/** Pane `key`'s editor side laid out `width` points wide. */
export function reportEditorSide(key: PaneKey, width: number): void {
  if (widths.value[key] !== width) widths.value = { ...widths.value, [key]: width }
}
