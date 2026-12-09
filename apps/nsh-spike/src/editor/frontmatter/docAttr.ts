// A document attribute (`template`, `defaultTemplateArgs`) set from the app:
// a step of its own (`docAttr`), undoable, that `setContent` never touches.
//
// A page keeps these attributes beside its blocks (main's `DocAttrsSync`, the
// page's Yjs map `attrs`), so they are written apart from the blocks
// (`pages/pages.ts`), and values that come from elsewhere (the other pane's
// editor) are set without an undo step of their own (`setDocAttrs`).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichEditorSession, RichNodeJSON, RichStepJSON } from "nsh/base"

/** The document attributes a page keeps beside its blocks (main's `DocAttrsSync` keys). */
export const DOC_ATTR_KEYS = ["template", "defaultTemplateArgs"] as const

/** A page's document attributes: `null` (or absent) is none. */
export type DocAttrs = Partial<Record<(typeof DOC_ATTR_KEYS)[number], unknown>>

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Sets attribute `attr` of the document to `value` (`null` clears it). */
export function setDocAttr(editor: RichEditorSession, attr: string, value: unknown): void {
  editor.dispatch({ steps: [{ stepType: "docAttr", attr, value }] })
}

/** The page attributes of document `doc` (absent ones as `null`). */
export function docAttrsOf(doc: Pick<RichNodeJSON, "attrs">): DocAttrs {
  const attrs: DocAttrs = {}
  for (const key of DOC_ATTR_KEYS) attrs[key] = doc.attrs?.[key] ?? null
  return attrs
}

/** The attributes of `next` that differ from `was`, `null` for one taken away; `null` when none do. */
export function changedDocAttrs(was: DocAttrs, next: DocAttrs): DocAttrs | null {
  const changed: DocAttrs = {}
  let any = false
  for (const key of DOC_ATTR_KEYS) {
    if (same(was[key], next[key])) continue
    changed[key] = next[key] ?? null
    any = true
  }
  return any ? changed : null
}

/**
 * Makes `editor`'s page attributes `attrs`, in one transaction kept out of
 * the undo history: they come from elsewhere (the other pane's editor), so
 * undo here must not take them back.
 */
export function setDocAttrs(editor: RichEditorSession, attrs: DocAttrs): void {
  const changed = changedDocAttrs(docAttrsOf(editor.getJSON()), attrs)
  if (!changed) return
  const steps: RichStepJSON[] = Object.entries(changed).map(([attr, value]) => ({ stepType: "docAttr", attr, value }))
  editor.dispatch({ steps, meta: { addToHistory: false } })
}
