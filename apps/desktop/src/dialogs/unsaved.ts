// The unsaved-changes guard: what must be asked before the window closes, the
// app quits or an update restarts it. Each feature that holds work not yet
// saved tells `useUnsavedGuard` which documents those are; `guarded` then asks
// once, naming them, before it runs the action (main's `confirmUnsaved`).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { onUnmounted } from "nsh-vue"
import { confirm } from "./prompt"

type Source = () => readonly string[]

const sources = new Set<Source>()

/** Registers `unsaved` (the names of what isn't saved) for as long as the calling component lives. */
export function useUnsavedGuard(unsaved: Source): void {
  sources.add(unsaved)
  onUnmounted(() => sources.delete(unsaved))
}

/** Registers `unsaved`; returns the function that removes it. */
export function addUnsavedSource(unsaved: Source): () => void {
  sources.add(unsaved)
  return () => void sources.delete(unsaved)
}

/** The names of everything unsaved now, each once. */
export function unsavedNames(): string[] {
  return [...new Set([...sources].flatMap((source) => source()))]
}

/** The sentence listing `names` for the question. */
export function unsavedMessage(names: readonly string[], action: string): string {
  const list = names.length === 1 ? `“${names[0]}” has` : `${names.map((n) => `“${n}”`).join(", ")} have`
  return `${list} changes that aren't saved. ${action} anyway and lose them?`
}

/**
 * Whether `action` ("Close", "Quit", "Restart") may go ahead: at once when
 * nothing is unsaved, otherwise once the user agrees to lose the changes.
 */
export async function confirmUnsaved(action: string): Promise<boolean> {
  const names = unsavedNames()
  if (names.length === 0) return true
  return confirm("Unsaved changes", unsavedMessage(names, action), `${action} anyway`, { cancel: "Keep editing", danger: true })
}

/** Runs `run` when `confirmUnsaved(action)` allows it. */
export async function guarded(action: string, run: () => unknown): Promise<void> {
  if (await confirmUnsaved(action)) await run()
}
