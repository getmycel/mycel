// A value worked out from signals, read as `.value` like a computed. Not
// cached: whoever reads it (a binding, a watch) tracks what it reads, and it
// can't go away with the component that happened to make it first. A pane's
// session is made by whichever of its parts (the strip, the rail, the view)
// asks for it first, and outlives that part (a pane shown blank and then with
// its page mounts its parts again), so nothing in it may belong to a component:
// a `computed` made there stops updating when that component goes.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.

export interface Derived<T> {
  readonly value: T
}

/** `fn`'s result as a read-only ref, worked out again at each read. */
export function derived<T>(fn: () => T): Derived<T> {
  return {
    get value() {
      return fn()
    },
  }
}
