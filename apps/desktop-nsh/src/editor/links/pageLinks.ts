// Links between pages (`core/packages/editor/src/page-links.ts`): a page link
// is an ordinary link mark whose `href` is `mycel://page/<id>`, so it
// round-trips as `#link("mycel://page/<id>")[..]` and plain `typst` compiles
// it as a link. The pure parts: the href, where the links are in a document,
// and the `[[` menu's page search.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichNodeJSON } from "nsh/base"
import { nodeSize } from "../blocks"

/** The `href` prefix of page links (the workspace's own: pages and their backlinks use it too). */
export const PAGE_LINK_PREFIX = "mycel://page/"

/** The `href` of a link to page `id`. */
export function pageLinkHref(id: string): string {
  return `${PAGE_LINK_PREFIX}${id}`
}

/** The page a link points at, if `href` is a page link. */
export function pageLinkId(href: unknown): string | undefined {
  if (typeof href !== "string" || !href.startsWith(PAGE_LINK_PREFIX)) return undefined
  return href.slice(PAGE_LINK_PREFIX.length).split(/[?#]/)[0] || undefined
}

/** A page the `[[` menu can link to. */
export interface LinkablePage {
  id: string
  title: string
  /** Where it is, e.g. `Thesis / Chapters`, shown as the item's hint. */
  location?: string
}

/** A page link in the document: the page and the text's range. */
export interface PageLinkRange {
  id: string
  from: number
  to: number
}

/** The page links in `doc` with their positions, in document order. */
export function pageLinksInDoc(doc: RichNodeJSON): PageLinkRange[] {
  const links: PageLinkRange[] = []
  const walk = (node: RichNodeJSON, start: number) => {
    let pos = start
    for (const child of node.content ?? []) {
      if (child.type === "text") {
        const href = (child.marks?.find((m) => m.type === "link")?.attrs as { href?: unknown } | undefined)?.href
        const id = pageLinkId(href)
        const to = pos + (child.text?.length ?? 0)
        if (id) {
          const last = links.at(-1)
          // Adjacent text nodes (a link with bold in it) make one link.
          if (last && last.id === id && last.to === pos) last.to = to
          else links.push({ id, from: pos, to })
        }
      } else if (child.content?.length) {
        walk(child, pos + 1)
      }
      pos += nodeSize(child)
    }
  }
  walk(doc, 0)
  return links
}

/** Pages matching `query` (every word in the title or location), best first: titles starting with the query lead. */
export function filterPages(query: string, pages: readonly LinkablePage[]): LinkablePage[] {
  const q = query.trim().toLowerCase()
  const words = q.split(/\s+/).filter(Boolean)
  const matches = pages.filter((p) => {
    const haystack = `${p.title} ${p.location ?? ""}`.toLowerCase()
    return words.every((w) => haystack.includes(w))
  })
  const starts = (p: LinkablePage) => (q && p.title.toLowerCase().startsWith(q) ? 0 : 1)
  return matches.sort((a, b) => starts(a) - starts(b))
}

/** The `[[query` that ends `text` (the text before a caret), with where it starts in `text`. */
export function pageQueryIn(text: string): { text: string; query: string; start: number } | undefined {
  const match = /\[\[([^[\]\n￼]{0,60})$/.exec(text)
  return match ? { text: match[0], query: match[1] ?? "", start: match.index } : undefined
}
