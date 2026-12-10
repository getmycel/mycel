// Page links in one editor: the `[[` menu that searches the workspace's pages
// and links one, links to pages that are gone marked as missing, Ctrl/Cmd-click
// opening the page, and what the link bubble says of a page link (the page's
// title now, and Open going to the page).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { RichEditorPlugin, chain, defineExtension, deleteRange, insertContent, setTextSelection, type RichEditorSession } from "nsh/base"
import { watch } from "nsh-vue"
import { createPage } from "../../native/workspace"
import type { SlashItem, SlashText, SlashTrigger } from "../slash"
import { filterPages, pageLinkHref, pageLinkId, pageLinksInDoc, pageQueryIn, type LinkablePage } from "./pageLinks"
import { linkablePages, openLinkedPage, pageTitle, pagesKnown, workspacePages } from "./pages"

/** The decorations' key (a page link that is missing is muted and struck through). */
export const MISSING_KEY = "mycelPageLinksMissing"
const MISSING_CLASS = "text-muted-foreground line-through"

/** How many pages the menu lists. */
const LIMIT = 30

/** Replaces `from..to` with `title` linked to page `id`, then a plain space. */
function insertLink(editor: RichEditorSession, from: number, to: number, id: string, title: string): void {
  const link = { type: "text", text: title || "Untitled", marks: [{ type: "link", attrs: { href: pageLinkHref(id) } }] }
  editor.run(chain([setTextSelection(from), deleteRange({ from, to }), insertContent([link, { type: "text", text: " " }])]))
}

export type PageLinks = ReturnType<typeof createPageLinks>

/** The page links of one editor; `pageId` is the page it shows (left out of the menu). */
export function createPageLinks(options: { pageId: () => string | null }) {
  let editor: RichEditorSession | undefined
  let drawn = ""
  /** Owns the decorations (the editor wants a plugin by their key). */
  const extension = defineExtension({ name: "mycelPageLinks", addProseMirrorPlugins: () => [new RichEditorPlugin(MISSING_KEY)] })

  /** `[[query` before the caret. */
  const find = (session: RichEditorSession): SlashText | undefined => {
    const selection = session.selection
    if (!session.isEditable || selection.type !== "text" || selection.anchor !== selection.head) return undefined
    const pos = selection.anchor ?? 0
    const at = session.resolve(pos) as { parent?: string; start?: number } | null
    if (!at || typeof at.start !== "number" || at.parent === "codeBlock") return undefined
    const text = session.textBetween(Math.max(at.start, pos - 80), pos)
    const found = pageQueryIn(text)
    if (!found) return undefined
    const from = pos - found.text.length
    // An atom in between would put the text out of step with the positions.
    if (session.textBetween(from, pos) !== found.text) return undefined
    return { query: found.query, text: found.text, from, to: pos }
  }

  const trigger: SlashTrigger = {
    find,
    items(found) {
      const here = options.pageId()
      const pages: LinkablePage[] = linkablePages().filter((p) => p.id !== here)
      const list: SlashItem[] = filterPages(found.query, pages)
        .slice(0, LIMIT)
        .map((page) => ({
          id: `page:${page.id}`,
          label: page.title || "Untitled",
          hint: page.location ? `Page · ${page.location}` : "Page",
          keywords: page.location ?? "",
          run: (session, range) => insertLink(session, range.from, range.to, page.id, page.title),
        }))
      const title = found.query.trim()
      if (title && !list.some((item) => item.label.toLowerCase() === title.toLowerCase())) {
        list.push({
          id: "page:new",
          label: `New page “${title}”`,
          hint: "Create and link",
          keywords: "",
          run: (session, range) => {
            void createPage(title).then((id) => {
              // The typed text may have moved on while the page was made.
              const same = session.textBetween(range.from, range.to) === found.text
              if (same) insertLink(session, range.from, range.to, id, title)
              else session.insertContent({ type: "text", text: title, marks: [{ type: "link", attrs: { href: pageLinkHref(id) } }] })
            })
          },
        })
      }
      return list
    },
  }

  /** Marks links whose page is gone (once the pages are known). */
  function decorate() {
    if (!editor) return
    const missing = pagesKnown() ? pageLinksInDoc(editor.getJSON()).filter((link) => pageTitle(link.id) === undefined) : []
    const signature = JSON.stringify(missing)
    if (signature === drawn) return
    drawn = signature
    editor.setDecorations(
      MISSING_KEY,
      missing.map((link) => ({ from: link.from, to: link.to, kind: "inline" as const, attrs: { class: MISSING_CLASS } })),
    )
  }

  return {
    trigger,
    /** For the editor's extensions. */
    extension,
    /** Follows `session`'s document and the workspace's pages from now on. */
    attach(session: RichEditorSession) {
      editor = session
      session.on("revision", decorate)
      watch(() => workspacePages(), decorate)
      decorate()
    },
    /** What the link bubble shows for `href`: the page's title (or that it is gone) for a page link, else `undefined`. */
    label(href: string | null): string | undefined {
      const id = pageLinkId(href)
      if (!id) return undefined
      const title = pageTitle(id)
      return title === undefined && pagesKnown() ? "This page no longer exists" : title
    },
    /** Opens `href` when it is a page link; whether it was one. */
    open(href: string | null): boolean {
      const id = pageLinkId(href)
      if (!id) return false
      if (pageTitle(id) !== undefined) openLinkedPage(id)
      return true
    },
    /** A mouse release at `page` (page coordinates) with Ctrl or Command held, on a page link: opens it. Whether it did. */
    clicked(page: { x: number; y: number }, withModifier: boolean): boolean {
      if (!editor || !withModifier) return false
      const pos = editor.posAtPageCoords(page)
      if (pos === null) return false
      const link = pageLinksInDoc(editor.getJSON()).find((l) => pos >= l.from && pos <= l.to)
      if (!link) return false
      if (pageTitle(link.id) !== undefined) openLinkedPage(link.id)
      return true
    },
  }
}
