// The error a facade function gives while its Rust half isn't written yet.
//
// Async stubs reject with it (they never throw); sync ones (listener
// registration) throw it. Its `name` is the facade function, e.g.
// `"engine.jumpFromClick"`, and NATIVE_TODO.md lists what Rust must add for each.

/** A facade function the Rust side (`mycel-native`) doesn't provide yet. */
export class NotNative extends Error {
  /** The facade function, `"<module>.<function>"`. */
  readonly function: string

  constructor(name: string) {
    super(`${name} isn't in mycel-native yet (see src/native/NATIVE_TODO.md)`)
    this.name = "NotNative"
    this.function = name
  }
}

/** Whether `error` is a `NotNative`: a UI can show "not available yet" instead of a failure. */
export function isNotNative(error: unknown): error is NotNative {
  return error instanceof NotNative
}

/** A rejected promise for async stub `name`. */
export function notNative(name: string): Promise<never> {
  return Promise.reject(new NotNative(name))
}
