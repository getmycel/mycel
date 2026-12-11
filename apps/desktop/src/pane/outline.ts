// The document's headings for the rail's Contents tab, read from the editor's
// document JSON (the web app's `documentOutline`, which reads ProseMirror
// nodes): headings up to a level, in order, including those inside function
// blocks, empty ones left out. A heading's `path` is the child indices from
// the root, as the editor's `revealBlock` takes them.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.

/** One heading of the document. */
export interface OutlineEntry {
  level: number
  text: string
  /** Child indices from the root. */
  path: number[]
  /** The number Typst gave the heading (`2.1`), when known. */
  number?: string
}

interface JsonNode {
  type?: string
  attrs?: { level?: unknown }
  text?: string
  content?: JsonNode[]
}

/** Blocks whose children are text, not more blocks. */
const TEXTBLOCKS = new Set(["paragraph", "heading", "title", "codeBlock"])

/** The plain text of a node. */
const textOf = (node: JsonNode): string => node.text ?? (node.content ?? []).map(textOf).join("")

/** Headings deeper than this aren't listed (Typst's own outlines usually stop at 2–3). */
export const OUTLINE_DEPTH = 3

/** The headings of `blocks` (the editor's JSON) up to `maxLevel`; none when it isn't a document. */
export function outlineOf(blocks: string, maxLevel = OUTLINE_DEPTH): OutlineEntry[] {
  let doc: JsonNode
  try {
    doc = JSON.parse(blocks) as JsonNode
  } catch {
    return []
  }
  const entries: OutlineEntry[] = []
  const walk = (node: JsonNode, path: number[]) => {
    ;(node.content ?? []).forEach((child, index) => {
      const at = [...path, index]
      if (child.type === "heading") {
        const level = Number(child.attrs?.level ?? 1)
        const text = textOf(child).trim()
        if (level <= maxLevel && text) entries.push({ level, text, path: at })
      } else if (!TEXTBLOCKS.has(child.type ?? "") && child.content?.length) {
        walk(child, at)
      }
    })
  }
  walk(doc, [])
  return entries
}

/** The key a contents entry is known by. */
export const entryKey = (entry: Pick<OutlineEntry, "path">): string => entry.path.join(".")

/** Whether two outlines list the same headings (the list needn't render again). */
export const sameOutline = (a: readonly OutlineEntry[], b: readonly OutlineEntry[]): boolean =>
  a.length === b.length && a.every((e, i) => e.level === b[i]?.level && e.text === b[i]?.text && e.path.join() === b[i]?.path.join() && e.number === b[i]?.number)
