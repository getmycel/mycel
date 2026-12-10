// What a press on a rendered call does (main's `function-view.ts` and
// `table.ts: openTableAsBlocks`): a `#table(..)` the table block can hold
// opens as that table, caret in its first cell; any other bodyless call
// becomes a raw Typst block holding its source, whose field opens, so it is
// edited as Typst with its render above. Each is one transaction.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichNodeJSON, RichTransactionJSON } from "nsh/base"
import { replaceStep } from "./typing"

/** Whether `source` is a `#table(..)` call, one that may open as a table block. */
export const isTableCall = (source: string): boolean => /^#?table\(/.test(source.trimStart())

/** The attributes every block keeps through a conversion. */
function blockAttrs(node: RichNodeJSON): Record<string, unknown> {
  const attrs = (node.attrs ?? {}) as Record<string, unknown>
  return { id: attrs.id ?? null, tight: attrs.tight ?? null, label: attrs.label ?? null }
}

/**
 * The transaction putting the table that `source` imports as (`toBlocks`,
 * the Rust importer's JSON) in the place of the atom `node` at `pos`, caret
 * in its first cell; `null` when `source` isn't a `#table(..)` or doesn't
 * import as exactly one table (a call the block can't hold stays source).
 * The table keeps the atom's id and `tight`, and its label unless the call
 * was written with one.
 */
export function tableConversion(pos: number, node: RichNodeJSON, source: string, toBlocks: (source: string) => string): RichTransactionJSON | null {
  if (!isTableCall(source)) return null
  let blocks: RichNodeJSON[]
  try {
    blocks = (JSON.parse(toBlocks(source.trimStart().startsWith("#") ? source : `#${source}`)) as RichNodeJSON).content ?? []
  } catch {
    return null
  }
  const table = blocks.length === 1 ? blocks[0] : undefined
  if (table?.type !== "table") return null
  const own = blockAttrs(node)
  const attrs = { ...table.attrs, id: own.id, tight: own.tight, label: (table.attrs as { label?: unknown } | undefined)?.label ?? own.label }
  // table > row > cell > paragraph: the paragraph's inside is four steps in.
  const caret = pos + 4
  return { steps: [replaceStep(pos, pos + 1, [{ ...table, attrs }])], selection: { type: "text", anchor: caret, head: caret } }
}

/** The transaction turning the call atom `node` at `pos` into a raw Typst block of `source`, selected. */
export function rawConversion(pos: number, node: RichNodeJSON, source: string): RichTransactionJSON {
  return {
    steps: [replaceStep(pos, pos + 1, [{ type: "rawTypst", attrs: { ...blockAttrs(node), source } }])],
    selection: { type: "node", anchor: pos },
  }
}
