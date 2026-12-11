// The block menu: `/` or `#` in an empty paragraph opens a filterable list of
// blocks to insert, as `core/packages/editor/src/slash.ts` does for Tiptap.
// After `#` the query is a function name, so `(`, `[` or a space closes it and
// leaves the typed text. Arrows move, Enter or Tab choose, Escape closes it
// and keeps the text (until the query no longer grows from it).
//
// The keys are taken natively while the menu is open (`RichEditorPlugin`'s
// `captureKeys`); the query is read from the editor's state after each change.
import {
  RichEditorPlugin,
  chain,
  command,
  deleteRange,
  insertContent,
  insertTable,
  setBlockType,
  type RichCommand,
  type RichEditorSession,
  type RichNodeJSON,
} from "nsh/base"

/** One insertable block. */
export interface SlashItem {
  id: string
  label: string
  /** The Typst it stands for, shown beside the label (`==`). */
  hint: string
  /** More words the filter matches. */
  keywords: string
  /** What turns the (emptied) paragraph into the block. */
  command?: RichCommand
  /**
   * Instead of `command`, for an item that needs more than one command (a dialog, a document
   * attribute, an import): it owns the `/query` text at `range`, and takes it out itself.
   */
  run?: (editor: RichEditorSession, range: { from: number; to: number }, menu: { suppress(text: string): void }) => void
}

/** The blocks the menu offers, in order. */
export const SLASH_ITEMS: readonly SlashItem[] = [
  { id: "h1", label: "Heading 1", hint: "=", keywords: "h1", command: setBlockType("heading", { level: 1 }) },
  { id: "h2", label: "Heading 2", hint: "==", keywords: "subtitle h2", command: setBlockType("heading", { level: 2 }) },
  { id: "h3", label: "Heading 3", hint: "===", keywords: "h3", command: setBlockType("heading", { level: 3 }) },
  { id: "title", label: "Title", hint: "#title", keywords: "document title", command: setBlockType("title") },
  { id: "bullet", label: "Bulleted list", hint: "-", keywords: "ul unordered", command: command("toggleBulletList") },
  { id: "numbered", label: "Numbered list", hint: "+", keywords: "ol ordered enum", command: command("toggleOrderedList") },
  { id: "task", label: "Task list", hint: "[ ]", keywords: "todo checkbox", command: command("toggleTaskList") },
  { id: "quote", label: "Quote", hint: "#quote", keywords: "blockquote", command: command("toggleBlockquote") },
  { id: "code", label: "Code block", hint: "```", keywords: "raw pre", command: command("toggleCodeBlock") },
  { id: "math", label: "Math", hint: "$ $", keywords: "equation formula", command: insertContent({ type: "mathBlock", attrs: { src: "" } }) },
  { id: "typst", label: "Typst code", hint: "#", keywords: "raw source function", command: insertContent({ type: "rawTypst", attrs: { source: "" } }) },
  { id: "divider", label: "Divider", hint: "#divider", keywords: "hr horizontal rule line divider", command: command("setHorizontalRule") },
  { id: "table", label: "Table", hint: "#table", keywords: "grid rows columns cells", command: insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
]

/** A call without a body to `name`, as one already in the page. */
export function functionItem(name: string): SlashItem {
  return {
    id: `fn:${name}`,
    label: `#${name}`,
    hint: "used here",
    keywords: "function template",
    command: insertContent({ type: "functionCall", attrs: { name, args: [], hasBody: false } }),
  }
}

/** The functions the page already calls (bodyless calls), each once, at most `limit`. */
export function usedFunctions(doc: RichNodeJSON, limit = 20): string[] {
  const seen = new Set<string>()
  const visit = (node: RichNodeJSON) => {
    if (seen.size >= limit) return
    const name = node.attrs?.name
    if ((node.type === "functionCall" || node.type === "functionBlock") && typeof name === "string" && name) seen.add(name)
    node.content?.forEach(visit)
  }
  visit(doc)
  return [...seen]
}

/** The items whose label, id and keywords hold every word of `query`. */
export function filterItems(query: string, items: readonly SlashItem[]): SlashItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter((item) => {
    const haystack = `${item.label} ${item.id} ${item.keywords}`.toLowerCase()
    return words.every((word) => haystack.includes(word))
  })
}

/** What the paragraph with the caret holds, for `slashQuery`. */
export interface SlashContext {
  /** The textblock's type. */
  block: string
  /** Its whole text. */
  text: string
  /** The caret is at its end. */
  atEnd: boolean
  /** It is in a table cell (which holds paragraphs: none of the blocks fit). */
  inCell: boolean
}

/** `/query` or `#name`: the paragraph's whole text, typed up to the caret. */
const QUERY = /^\/[^\n/]{0,30}$|^#[\p{L}_][\p{L}\p{N}_-]{0,29}$|^#$/u

/** The menu's query (without its `/` or `#`), or `undefined` when it isn't open there. */
export function slashQuery(context: SlashContext): string | undefined {
  if (context.block !== "paragraph" || !context.atEnd || context.inCell) return undefined
  return QUERY.test(context.text) ? context.text.slice(1) : undefined
}

/** The open menu. */
export interface SlashState {
  query: string
  items: readonly SlashItem[]
  active: number
  /** The `/query` text's range, replaced by the chosen block. */
  from: number
  to: number
}

/** The command running `item` in place of the query at `from..to`: one undo step. */
export function slashCommand(item: SlashItem, from: number, to: number): RichCommand {
  return item.command ? chain([deleteRange({ from, to }), item.command]) : deleteRange({ from, to })
}

/** The plugin taking the menu's keys while it is open. Its `capturing` follows the menu. */
export function slashPlugin(onKey: (key: string) => void): RichEditorPlugin {
  return new RichEditorPlugin("mycelSlash").captureKeys(["ArrowUp", "ArrowDown", "Enter", "Tab", "Escape"], onKey)
}

/** The paragraph with the caret, when it holds a menu query. */
export interface SlashText {
  query: string
  /** The paragraph's text: the trigger and the query. */
  text: string
  from: number
  to: number
}

/** The query at `editor`'s caret, or `undefined`. */
export function slashText(editor: RichEditorSession): SlashText | undefined {
  const selection = editor.selection
  if (!editor.isEditable || selection.type !== "text" || selection.anchor !== selection.head) return undefined
  const pos = selection.anchor ?? 0
  const at = editor.resolve(pos) as { parent?: string; start?: number; end?: number } | null
  if (!at || typeof at.start !== "number" || typeof at.end !== "number" || typeof at.parent !== "string") return undefined
  const text = editor.textBetween(at.start, at.end, "\n")
  const inCell = editor.findParentNode("tableCell", pos) !== null || editor.findParentNode("tableHeader", pos) !== null
  const query = slashQuery({ block: at.parent, text, atEnd: pos === at.end, inCell })
  return query === undefined ? undefined : { query, text, from: at.start, to: at.end }
}

/**
 * The menu for `found`, keeping the highlight of `previous` while the query stays. `extra` are
 * more items after the built-in ones (the template's functions, plugin commands, Image), filtered
 * with them; functions already used in the page come last, unless `extra` has one by that id.
 */
export function slashMenu(
  found: SlashText,
  doc: RichNodeJSON,
  previous: SlashState | undefined,
  extra: readonly SlashItem[] = [],
): SlashState | undefined {
  const ids = new Set(extra.map((item) => item.id))
  const used = usedFunctions(doc).map(functionItem).filter((item) => !ids.has(item.id))
  return menuOf(found, filterItems(found.query, [...SLASH_ITEMS, ...extra, ...used]), previous)
}

/** The menu of `items` for `found` (already filtered), or `undefined` when there are none. */
export function menuOf(found: SlashText, items: readonly SlashItem[], previous: SlashState | undefined): SlashState | undefined {
  if (!items.length) return undefined
  const active = previous?.query === found.query ? Math.min(previous.active, items.length - 1) : 0
  return { query: found.query, items, active, from: found.from, to: found.to }
}

/**
 * Another trigger that opens the same menu (`@` for references, `[[` for pages): `find` reads the
 * query at the caret, `items` are the choices for it, each owning the text it replaces (`run`).
 */
export interface SlashTrigger {
  find(editor: RichEditorSession): SlashText | undefined
  items(found: SlashText): readonly SlashItem[]
}

/** A highlight moved by `by` rows, wrapping around. */
export function moveActive(state: SlashState, by: number): SlashState {
  const count = state.items.length
  return { ...state, active: (state.active + by + count) % count }
}
