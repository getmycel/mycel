// The "Add a source" question: `askForSource` opens the dialog (`SourceDialog.vue`,
// mounted with the other dialogs) and resolves with what was added, or `null`
// when it was cancelled. Plain .ts: the `vue` alias is only for .vue files.
import { shallowRef } from "nsh-vue"

/** What the dialog hands back: the new entries as BibTeX text, and their keys. */
export interface AddedSources {
  /** The entries, separated by blank lines. */
  text: string
  keys: string[]
}

/** A question being asked, for `SourceDialog.vue`. */
export interface SourceAsk {
  /** The keys the page already uses (a new key must avoid them). */
  taken: ReadonlySet<string>
  /** Keeps the entries; rejecting keeps the dialog open with the error's message. */
  save: (added: AddedSources) => Promise<void>
  answer: (added: AddedSources | null) => void
}

const queue = shallowRef<readonly SourceAsk[]>([])

/** The question on screen: the first one waiting. */
export const currentSourceAsk = (): SourceAsk | undefined => queue.value[0]

/** Answers the question on screen and shows the next. */
export function answerSource(added: AddedSources | null): void {
  const [first, ...rest] = queue.value
  if (!first) return
  queue.value = rest
  first.answer(added)
}

/**
 * Asks for a source. `save` runs when the user adds it; if it rejects the dialog
 * stays open and shows why, so nothing is lost. Resolves once saved, or `null` on cancel.
 */
export function askForSource(taken: Iterable<string>, save: (added: AddedSources) => Promise<void> = () => Promise.resolve()): Promise<AddedSources | null> {
  return new Promise((resolve) => {
    queue.value = [...queue.value, { taken: new Set(taken), save, answer: resolve }]
  })
}
