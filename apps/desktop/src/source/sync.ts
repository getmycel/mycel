// Keeping the source editor and the block document in step with small edits
// (the web app's `apps/web/src/source/sync.ts`). The source text a user types
// isn't what serializing the blocks gives back (Typst's spacing is
// normalized), so neither side is ever rewritten whole: blocks change only
// where the parsed source differs, and the text only where the serialized
// blocks differ from what they were.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichTransactionJSON } from "nsh/base"
import type { BlockDoc } from "../native/engine"

/** The transaction meta key that marks the blocks a source edit replaced, so they aren't reported back as edits made elsewhere. */
export const SOURCE_META = "mycel-source"

/** Replace `[from, to)` with `insert` (UTF-16 offsets). */
export interface TextEdit {
  from: number
  to: number
  insert: string
}

/** The one edit that turns `before` into `after` (`null` when they are equal). */
export function textEdit(before: string, after: string): TextEdit | null {
  if (before === after) return null
  let start = 0
  const shorter = Math.min(before.length, after.length)
  while (start < shorter && before.charCodeAt(start) === after.charCodeAt(start)) start++
  let end = 0
  while (end < shorter - start && before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)) {
    end++
  }
  // Don't split a surrogate pair at either edge.
  if (start > 0 && isHighSurrogate(before.charCodeAt(start - 1))) start--
  if (end > 0 && isLowSurrogate(before.charCodeAt(before.length - end))) end--
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) }
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff

/** `value` with every node's `id` attribute cleared (ids are the editor's, not the source's). */
export function withoutIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutIds)
  if (!value || typeof value !== "object") return value
  const node = value as { attrs?: Record<string, unknown>; content?: unknown[] }
  const copy: Record<string, unknown> = { ...node }
  if (node.attrs && "id" in node.attrs) copy.attrs = { ...node.attrs, id: null }
  if (node.content) copy.content = node.content.map(withoutIds)
  return copy
}

/** A document as the block editor writes it: its schema's attribute defaults filled in. */
export type Normalize = (doc: BlockDoc) => BlockDoc

/**
 * `doc`'s top-level blocks as `normalize` writes them (default attributes
 * filled in) and without block ids, which parsed blocks lack and the editor's
 * carry: the same blocks compare equal whichever side they come from.
 */
export function comparableBlocks(doc: BlockDoc, normalize: Normalize): unknown[] {
  return withoutIds((normalize(doc).content as unknown[] | undefined) ?? []) as unknown[]
}

/** Replace the top-level blocks `[from, to)` with `insert`. */
export interface BlockEdit {
  from: number
  to: number
  insert: unknown[]
}

/** The one run of top-level blocks that differs between `before` and `after` (`null` when none does). */
export function blockEdit(before: readonly unknown[], after: readonly unknown[]): BlockEdit | null {
  const a = before.map((node) => JSON.stringify(node))
  const b = after.map((node) => JSON.stringify(node))
  let start = 0
  const shorter = Math.min(a.length, b.length)
  while (start < shorter && a[start] === b[start]) start++
  let end = 0
  while (end < shorter - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  if (start === a.length && start === b.length) return null
  return { from: start, to: a.length - end, insert: after.slice(start, after.length - end) }
}

/**
 * Where `edit`, made against `base`, falls in `current`, which changed
 * elsewhere meanwhile: the blocks it replaces must be unchanged, found where
 * they were counted from the start (nothing added or removed before them) or
 * from the end (nothing added or removed after them). `null` when neither
 * holds, that is when the same blocks were changed both ways.
 */
export function rebaseBlockEdit(edit: BlockEdit, base: readonly unknown[], current: readonly unknown[]): BlockEdit | null {
  const key = (node: unknown) => JSON.stringify(node)
  const a = base.map(key)
  const b = current.map(key)
  const replaced = a.slice(edit.from, edit.to)
  const matchesAt = (at: number) =>
    at >= 0 && at + replaced.length <= b.length && replaced.every((node, i) => b[at + i] === node)
  // Counted from the start: everything before the edit is unchanged.
  if (a.slice(0, edit.from).every((node, i) => b[i] === node) && matchesAt(edit.from)) {
    return { from: edit.from, to: edit.from + replaced.length, insert: edit.insert }
  }
  // Counted from the end: everything after it is unchanged.
  const shift = b.length - a.length
  const after = a.slice(edit.to)
  if (after.every((node, i) => b[edit.to + shift + i] === node) && matchesAt(edit.from + shift)) {
    return { from: edit.from + shift, to: edit.to + shift, insert: edit.insert }
  }
  return null
}

/** What bringing a document to parsed source changes: the doc attributes to set and the blocks to replace. */
export interface BlocksPlan {
  attrs: Record<string, unknown>
  edit: BlockEdit | null
}

/**
 * What {@link applyBlocks} changes in `current` (the editor's document) to
 * bring it to `doc`, parsed from source, with `base` the source the blocks
 * were last in step with, parsed. `null` when nothing changes.
 */
export function planBlocks(current: BlockDoc, doc: BlockDoc, base: BlockDoc | undefined, normalize: Normalize): BlocksPlan | null {
  const comparable = (value: BlockDoc) => comparableBlocks(value, normalize)
  const now = comparable(current)
  const parsed = comparable(doc)
  const before = base ? comparable(base) : now
  const typed = blockEdit(before, parsed)
  const edit = typed && base ? (rebaseBlockEdit(typed, before, now) ?? blockEdit(now, parsed)) : typed
  // Attributes the source expresses (the template); others, such as the default
  // template's options kept outside the source, are left alone.
  const was = (base?.attrs ?? {}) as Record<string, unknown>
  const next = (doc.attrs ?? {}) as Record<string, unknown>
  const attrs: Record<string, unknown> = {}
  for (const key of Object.keys(base ? { ...was, ...next } : next)) {
    if (JSON.stringify(was[key] ?? null) !== JSON.stringify(next[key] ?? null)) attrs[key] = next[key] ?? null
  }
  if (!edit && !Object.keys(attrs).length) return null
  return { attrs, edit }
}

/** What {@link applyBlocks} needs of the block editor's session (`RichEditorSession`). */
export interface BlockSession {
  getJSON(): unknown
  /** Position `pos` resolved: `{ depth, end, … }` (its depth, and its parent's content end). */
  resolve(pos: number): unknown
  dispatch(tr: RichTransactionJSON): void
}

/**
 * Where each top-level block of the session's document starts, and the
 * document's content end last: `count + 1` positions. A block with content
 * holds the position after its opening (depth 1, and its content's end
 * there); a leaf (an atom) is one position wide.
 */
export function topLevelPositions(session: BlockSession, count: number): number[] {
  const positions = [0]
  for (let i = 0; i < count; i++) {
    const start = positions[i]!
    const inside = session.resolve(start + 1) as { depth: number; end: number }
    positions.push(inside.depth >= 1 ? inside.end + 1 : start + 1)
  }
  return positions
}

/**
 * Brings the editor's document to `doc`, parsed from source: its attributes
 * (the template and its options) and the top-level blocks that differ. With
 * `base` (the source the blocks were last in step with, parsed) only what
 * changed since then is applied, so edits made meanwhile elsewhere in the
 * document stay. One transaction, marked {@link SOURCE_META}, so it is one undo
 * step. Returns whether anything changed.
 */
export function applyBlocks(session: BlockSession, doc: BlockDoc, base: BlockDoc | undefined, normalize: Normalize): boolean {
  const current = session.getJSON() as BlockDoc
  const plan = planBlocks(current, doc, base, normalize)
  if (!plan) return false
  const steps: RichTransactionJSON["steps"] = []
  for (const [attr, value] of Object.entries(plan.attrs)) steps.push({ stepType: "docAttr", attr, value })
  const { edit } = plan
  if (edit) {
    const count = ((current.content as unknown[] | undefined) ?? []).length
    const positions = topLevelPositions(session, Math.min(edit.to, count))
    // A document needs one block; an empty source leaves an empty paragraph.
    const fill = edit.from === 0 && edit.to === count && !edit.insert.length ? [{ type: "paragraph" }] : edit.insert
    steps.push({
      stepType: "replace",
      from: positions[edit.from]!,
      to: positions[edit.to]!,
      slice: { content: fill },
    })
  }
  session.dispatch({ steps, meta: { [SOURCE_META]: true } })
  return true
}
