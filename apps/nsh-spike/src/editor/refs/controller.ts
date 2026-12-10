// References in one editor: the `@` menu (the page's sources, the document's
// labels, "Add a source…"), and what a `@key` chip shows (the citation or the
// label's target, an unknown key marked). The document never changes for it:
// `@key` stays portable Typst, and the chip reads what it points at from here.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { chain, deleteRange, insertContent, insertContentAt, setTextSelection, type RichEditorSession } from "nsh/base"
import { shallowRef } from "nsh-vue"
import { isNotNative } from "../../native/not-native"
import { nodeSize } from "../blocks"
import { revealPath } from "../bridge"
import type { SlashItem, SlashText, SlashTrigger } from "../slash"
import { appendBibtex, bibFileFor, readCitations } from "./bibFiles"
import { bibliographyFiles, referenceKey, type ReferenceTarget } from "./bibtex"
import { documentLabels } from "./labels"
import { askForSource, type AddedSources } from "./sourceDialog"

/** How many matches the menu lists. */
const LIMIT = 30

const KIND_LABEL: Record<ReferenceTarget["kind"], string> = {
  citation: "Source",
  heading: "Section",
  figure: "Figure",
  table: "Table",
  equation: "Equation",
  label: "Label",
}

/** The `@query` before a collapsed caret, if it starts a word: `text` is `@query`. */
export function referenceQueryIn(before: string): { text: string; query: string } | undefined {
  const match = /(?:^|[\s(])(@[\p{L}\p{N}_:.-]{0,30})$/u.exec(before)
  const text = match?.[1]
  return text ? { text, query: text.slice(1) } : undefined
}

/** Targets matching `query` (every word in the key, text, detail or kind). */
export function filterReferences(query: string, targets: readonly ReferenceTarget[]): ReferenceTarget[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return targets.filter((t) => {
    const haystack = `${t.key} ${t.text} ${t.detail} ${KIND_LABEL[t.kind]}`.toLowerCase()
    return words.every((w) => haystack.includes(w))
  })
}

/** What a reference chip resolved to. */
export interface ResolvedReference {
  key: string
  supplement: string | null
  /** `undefined` when nothing has that key. */
  target: ReferenceTarget | undefined
  /** What the chip says: the target's text (and the supplement), else `@key`. */
  text: string
  /** Nothing has this key, and the bibliography was read: the chip is marked. */
  unknown: boolean
}

/** The id of the menu's last item, "Add a source…" (a key can't start with `:`). */
export const ADD_SOURCE_ID = "ref::add-source"

export type References = ReturnType<typeof createReferences>

/** The references of one editor, for page `pageId()`. */
export function createReferences(options: { pageId: () => string | null; /** The page's files changed (a `.bib` written). */ filesChanged?: () => void }) {
  let editor: RichEditorSession | undefined
  const citations = shallowRef<readonly ReferenceTarget[]>([])
  const labels = shallowRef<readonly ReferenceTarget[]>([])
  /** The page's files could be read: without that, an unknown key may only be one not loaded yet. */
  const citationsKnown = shallowRef(false)
  let loading = 0

  const targets = (): ReferenceTarget[] => [...labels.value, ...citations.value]

  /** Reads the labels again; replaced only when they changed. */
  function syncLabels() {
    if (!editor) return
    const next = documentLabels(editor.getJSON())
    if (JSON.stringify(next) !== JSON.stringify(labels.value)) labels.value = next
  }

  /** Reads the page's `.bib` files again. */
  async function loadCitations() {
    const id = options.pageId()
    const turn = ++loading
    if (!id) return
    const { citations: found, known } = await readCitations(id)
    if (turn !== loading) return
    if (JSON.stringify(found) !== JSON.stringify(citations.value)) citations.value = found
    citationsKnown.value = known
  }

  /** `@key` as the chip shows it. Reactive: reads the labels and the citations. */
  function resolve(source: string): ResolvedReference | undefined {
    const ref = referenceKey(source)
    if (!ref) return undefined
    const target = labels.value.find((t) => t.key === ref.key) ?? citations.value.find((t) => t.key === ref.key)
    const base = target?.text ?? `@${ref.key}`
    return {
      ...ref,
      target,
      text: ref.supplement && target ? `${base}, ${ref.supplement}` : base,
      unknown: target === undefined && citationsKnown.value,
    }
  }

  const find = (session: RichEditorSession): SlashText | undefined => {
    const selection = session.selection
    if (!session.isEditable || selection.type !== "text" || selection.anchor !== selection.head) return undefined
    const pos = selection.anchor ?? 0
    const at = session.resolve(pos) as { parent?: string; start?: number } | null
    if (!at || typeof at.start !== "number" || at.parent === "codeBlock") return undefined
    const before = session.textBetween(Math.max(at.start, pos - 40), pos)
    const found = referenceQueryIn(before)
    if (!found) return undefined
    const from = pos - found.text.length
    if (session.textBetween(from, pos) !== found.text) return undefined
    return { query: found.query, text: found.text, from, to: pos }
  }

  /** The reference `@key` and a space, replacing `from..to`. */
  function insertReference(session: RichEditorSession, key: string, from: number, to: number) {
    const content = [{ type: "rawInline", attrs: { source: `@${key}` } }, { type: "text", text: " " }]
    session.run(chain([setTextSelection(from), deleteRange({ from, to }), insertContent(content)]))
  }

  /** Keeps `added` in the page's bibliography file; rejects with a sentence for the dialog. Resolves with the file's path. */
  async function keepSource(added: AddedSources): Promise<string> {
    const id = options.pageId()
    if (!id || !editor) throw new Error("This document isn't a saved page, so there is no bibliography to add to.")
    const file = await bibFileFor(id, bibliographyFiles(editor.getJSON()))
    try {
      await appendBibtex(id, file, added.text)
    } catch (error) {
      if (isNotNative(error)) throw new Error("Adding a source isn't available in this build yet.")
      throw new Error(`Couldn't write ${file}: ${error instanceof Error ? error.message : String(error)}`)
    }
    options.filesChanged?.()
    await loadCitations()
    return file
  }

  /** "Add a source…": ask for it, add it to the page's bibliography file and cite it where `@query` was; cancelling puts `@query` back. */
  function addSource(session: RichEditorSession, found: SlashText, range: { from: number; to: number }, menu: { suppress(text: string): void }) {
    session.run(chain([setTextSelection(range.from), deleteRange(range)]))
    void (async () => {
      let file = ""
      const added = await askForSource(
        targets().map((t) => t.key),
        async (source) => void (file = await keepSource(source)),
      )
      if (!added) {
        session.insertContent(found.text)
        menu.suppress(found.text)
        return
      }
      if (added.keys.length === 1) session.insertContent([{ type: "rawInline", attrs: { source: `@${added.keys[0]}` } }, { type: "text", text: " " }])
      // Nothing prints a bibliography yet: one at the end of the document.
      if (!bibliographyFiles(session.getJSON())) {
        const end = nodeSize(session.getJSON()) - 2
        const call = { type: "functionCall", attrs: { name: "bibliography", args: [{ name: null, value: JSON.stringify(file) }], hasBody: false } }
        session.run(insertContentAt(end, call, { updateSelection: false }))
      }
    })()
  }

  const trigger: SlashTrigger = {
    find,
    items(found) {
      const matches: SlashItem[] = filterReferences(found.query, targets())
        .slice(0, LIMIT)
        .map((target) => ({
          id: `ref:${target.key}`,
          label: target.text,
          hint: `${KIND_LABEL[target.kind]} · @${target.key}`,
          keywords: target.detail,
          run: (session, range) => insertReference(session, target.key, range.from, range.to),
        }))
      matches.push({
        id: ADD_SOURCE_ID,
        label: "Add a source…",
        hint: "New · BibTeX or DOI",
        keywords: "",
        run: (session, range, menu) => addSource(session, found, range, menu),
      })
      return matches
    },
  }

  return {
    trigger,
    resolve,
    /** Follows `session`'s document (its labels) and the page's bibliography from now on. */
    attach(session: RichEditorSession) {
      editor = session
      syncLabels()
      session.on("revision", syncLabels)
      void loadCitations()
    },
    /** Sets the citations without reading the page's files (a host that has them another way, a test). */
    setCitations(list: readonly ReferenceTarget[]) {
      loading++
      citations.value = list
      citationsKnown.value = true
    },
    /** Reads the bibliography again (a source was added, a `.bib` edited). */
    reload: loadCitations,
    /** Shows the block a label is on. */
    jump(path: readonly number[]): boolean {
      return editor ? revealPath(editor, path) : false
    },
  }
}
