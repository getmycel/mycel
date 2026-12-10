// A content argument (`abstract: [This thesis …]`) as a document for a small
// rich-text editor, and back. The markup goes through the same Typst round
// trip as the main document, so bold, emphasis, math and paragraphs survive.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichNodeJSON } from "nsh/base"
import { Typst } from "mycel-native"
import { unwrapContent } from "../../library/templateOptions"

const EMPTY: RichNodeJSON = { type: "doc", content: [{ type: "paragraph" }] }

/** The argument `value` (`[…]`) as a document; markup the importer can't read stays editable as raw Typst. */
export function contentToDoc(value: string): RichNodeJSON {
  const markup = (unwrapContent(value) ?? "").trim()
  if (!markup) return EMPTY
  try {
    const doc = JSON.parse(Typst.toBlocks(markup)) as RichNodeJSON
    return doc.content?.length ? doc : EMPTY
  } catch {
    return { type: "doc", content: [{ type: "rawTypst", attrs: { source: markup } }] }
  }
}

/** The document as a content argument: `[…]`. */
export function docToContent(doc: RichNodeJSON): string {
  return `[${Typst.toTypst(JSON.stringify(doc)).trim()}]`
}

/** Runs `fn` once `ms` after the last `schedule`; `flush` runs a pending one now. */
export function debounced(fn: () => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    schedule() {
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = undefined
        fn()
      }, ms)
    },
    flush() {
      if (timer === undefined) return
      clearTimeout(timer)
      timer = undefined
      fn()
    },
  }
}
