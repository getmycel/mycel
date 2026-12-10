// Who owns the open document's template: the editor's lane says what the
// Template options dialog edits (the document's `template` attribute, or
// Mycel's default template when it has none), the signature of the template's
// function, and how to write the arguments back. "Template Options…" is dimmed
// while nobody does.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { onUnmounted, shallowRef } from "nsh-vue"
import type { FunctionInfo } from "../native/engine"
import type { TemplateArg, TemplateAttr } from "./templateOptions"

export interface TemplateOptionsSource {
  /** The template the form edits (Mycel's default one for a document without a template). */
  template: () => TemplateAttr
  /** Its function's signature, `undefined` while it loads. */
  signature: () => FunctionInfo | undefined
  /** The document sets up its own layout: no options apply, and the dialog says so. */
  ownLayout: () => boolean
  /** Writes the arguments back into the document. */
  save: (args: TemplateArg[]) => void
}

const source = shallowRef<TemplateOptionsSource | null>(null)

/** Registers the source for as long as the calling component lives. */
export function useTemplateOptions(mine: TemplateOptionsSource): void {
  source.value = mine
  onUnmounted(() => {
    if (source.value === mine) source.value = null
  })
}

/** The source now, `null` when no document has a template to edit (reactive). */
export const templateOptionsSource = (): TemplateOptionsSource | null => source.value
