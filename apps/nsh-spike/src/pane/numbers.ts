// The numbers Typst printed before the headings, for the rail's Contents (the web
// app's `headingNumber` and `numberedOutline`): each heading's source range in the
// compiled document is asked of the engine for the text it produced (`1.2 Title`),
// and the number is that text less the heading's own words.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { serialize, texts, type BlockSpan, type RangeText, type Serialized } from "../native/engine"
import { isNotNative } from "../native/not-native"
import { entryKey, type OutlineEntry } from "./outline"

/** The file the preview compiles the page as. */
const DOC_FILE = "/doc.typ"

/** What the numbering asks of the engine: the facade's calls, or a fake's. */
export interface NumberingPort {
  serialize(blocks: string): Promise<Serialized>
  texts(engineId: number, path: string, ranges: readonly (readonly [number, number])[]): Promise<RangeText[]>
}

const facade: NumberingPort = { serialize, texts }

/** The part of `printed` before the heading's own `text`: `2.1`, `Chapter 3:`; "" when it isn't there. */
export function headingNumber(printed: string, text: string): string {
  const shown = printed.trim()
  const own = text.trim().replace(/\s+/g, " ")
  if (!own || !shown.endsWith(own)) return ""
  return shown.slice(0, shown.length - own.length).trim()
}

const samePath = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((n, i) => n === b[i])

/**
 * Each of `entries`' number as the last compile printed it, by `entryKey`. `compiled` is the source
 * that compile read: `blocks` (the editor's document now) must serialize to it, else the engine's
 * ranges wouldn't be these headings' and `null` is returned (the numbers shown stay as they were).
 * A document with no numbering gives every heading "".
 */
export async function headingNumbers(
  entries: readonly OutlineEntry[],
  blocks: string,
  compiled: string | null,
  engineId: number,
  port: NumberingPort = facade,
): Promise<Map<string, string> | null> {
  if (compiled === null || entries.length === 0) return null
  try {
    const written = await port.serialize(blocks)
    if (written.source !== compiled) return null
    const spans = entries.map((entry) => written.spans.find((s: BlockSpan) => samePath(s.path, entry.path)))
    const asked = spans.flatMap((span, i) => (span ? [{ i, range: [span.start, span.end] as const }] : []))
    const printed = await port.texts(engineId, DOC_FILE, asked.map((a) => a.range))
    const out = new Map<string, string>()
    asked.forEach((a, n) => {
      const entry = entries[a.i]!
      out.set(entryKey(entry), headingNumber(printed[n]?.text ?? "", entry.text))
    })
    return out
  } catch (error) {
    if (!isNotNative(error)) console.warn("the heading numbers couldn't be read:", error)
    return null
  }
}

/** `entries` with the `numbers` found. */
export const withNumbers = (entries: readonly OutlineEntry[], numbers: ReadonlyMap<string, string> | null): OutlineEntry[] =>
  numbers ? entries.map((entry) => ({ ...entry, number: numbers.get(entryKey(entry)) ?? entry.number })) : [...entries]
