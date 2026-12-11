// The engine calls the preview makes, as one small port: the facade's own
// functions by default, replaceable (`setEnginePort`) so tests and fixtures
// give it a fake. What Rust doesn't do yet (`NotNative`) is `null`: the preview
// degrades (no jump, page sizes guessed) and everything else surfaces.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import * as engine from "../native/engine"
import { isNotNative } from "../native/not-native"

export type { BlockSpan, Compiled, CompileDetails, Jump, PagePoint, PageRect, Serialized } from "../native/engine"

export interface EnginePort {
  /** Compiles `source` in engine `id`; pages are PNGs `width` pixels wide; `defaultArgs` are the page's default-template options. */
  compile(id: engine.EngineId, source: string, width: number, defaultArgs?: unknown): Promise<engine.Compiled>
  /** What the last compile knew besides its pages, or `null` where Rust doesn't say yet. */
  details(id: engine.EngineId): Promise<engine.CompileDetails | null>
  /** Where a click on a page leads, or `null`. */
  jumpFromClick(id: engine.EngineId, page: number, x: number, y: number): Promise<engine.Jump | null>
  /** Where a source offset is on the pages, empty when it isn't shown or Rust can't say. */
  jumpFromCursor(id: engine.EngineId, path: string, offset: number): Promise<engine.PagePoint[]>
  /** `blocks` serialized with each block's span, or `null` where Rust can't say yet. */
  serialize(blocks: string): Promise<engine.Serialized | null>
  /** Where each byte range of `path` is drawn in the last compile (outline entries left out), empty where Rust can't say. */
  regions(id: engine.EngineId, path: string, ranges: engine.Ranges): Promise<engine.PageRect[][]>
}

/** `run` with `NotNative` turned into `fallback`: any other failure is the caller's. */
export async function degrade<T, F>(run: () => Promise<T>, fallback: F): Promise<T | F> {
  try {
    return await run()
  } catch (error) {
    if (isNotNative(error)) return fallback
    throw error
  }
}

const facade: EnginePort = {
  compile: (id, source, width, defaultArgs) => engine.compile(id, source, width, defaultArgs),
  details: (id) => degrade(() => engine.compileDetails(id), null),
  jumpFromClick: (id, page, x, y) => degrade(() => engine.jumpFromClick(id, page, x, y), null),
  jumpFromCursor: (id, path, offset) => degrade(() => engine.jumpFromCursor(id, path, offset), []),
  regions: (id, path, ranges) => degrade(() => engine.regions(id, path, ranges), []),
  serialize: (blocks) => degrade(() => engine.serialize(blocks), null),
}

let port: EnginePort = facade

/** The port in use. */
export const enginePort = (): EnginePort => port

/** Replaces the port (a fake in a test); `null` puts the facade back. */
export function setEnginePort(next: EnginePort | null): void {
  port = next ?? facade
}
