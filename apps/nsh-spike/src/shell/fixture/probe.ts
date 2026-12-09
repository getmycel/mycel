// Counts how many times each probe was made: a test of the shell reads it to
// see that a pane's content stays mounted while the layout changes.
const counts = new Map<string, number>()

/** Records one more making of `name`; returns how many there have been. */
export function mounted(name: string): number {
  const next = (counts.get(name) ?? 0) + 1
  counts.set(name, next)
  return next
}
