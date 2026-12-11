// The editor's context menu and the block handle's menu (main's
// `EditorContextMenu.vue`): Format…, Table…, Insert block below, Turn into…,
// Duplicate and Delete block, as menu entries for the block at a position,
// and what each entry does.
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  chain,
  command,
  deleteColumn,
  deleteRow,
  deleteTable,
  first,
  setBlockType,
  setNodeAttribute,
  setTextSelection,
  toggleHeaderRow,
  type RichCommand,
  type RichEditorSession,
  type RichNodeJSON,
} from "nsh/base"
import type { MenuEntry } from "../ui/types"
import { blockAt, deleteBlock, duplicateBlock, insertBlockBelow, nodeSize } from "./blocks"
import { FORMAT_MARKS, MARK_BUTTONS, clearFormatting, formatState, removeLink, toggleFormat, type FormatMark } from "./format"
import { selectionRange } from "./selection"

/** The kinds "Turn into…" offers, with how each is made and recognised. */
const TURN_INTO: readonly { id: string; label: string; node: string; attrs?: Record<string, unknown>; command: RichCommand }[] = [
  { id: "text", label: "Text", node: "paragraph", command: first([command("clearNodes"), setBlockType("paragraph")]) },
  { id: "h1", label: "Heading 1", node: "heading", attrs: { level: 1 }, command: setBlockType("heading", { level: 1 }) },
  { id: "h2", label: "Heading 2", node: "heading", attrs: { level: 2 }, command: setBlockType("heading", { level: 2 }) },
  { id: "h3", label: "Heading 3", node: "heading", attrs: { level: 3 }, command: setBlockType("heading", { level: 3 }) },
  { id: "title", label: "Title", node: "title", command: setBlockType("title") },
  { id: "bullet", label: "Bulleted list", node: "bulletList", command: command("toggleBulletList") },
  { id: "numbered", label: "Numbered list", node: "orderedList", command: command("toggleOrderedList") },
  { id: "task", label: "Task list", node: "taskList", command: command("toggleTaskList") },
  { id: "quote", label: "Quote", node: "blockquote", command: command("toggleBlockquote") },
  { id: "code", label: "Code block", node: "codeBlock", command: command("toggleCodeBlock") },
]

/** The table commands "Table…" offers. */
const TABLE_COMMANDS: Record<string, () => RichCommand> = {
  addRowBefore,
  addRowAfter,
  addColumnBefore,
  addColumnAfter,
  toggleHeaderRow,
  deleteRow,
  deleteColumn,
  deleteTable,
}

/** What the menu is for: the editor's state at the position it opened at. */
export interface MenuTarget {
  /** Text is selected. */
  hasText: boolean
  /** The caret or selection is in a link. */
  inLink: boolean
  /** It is in a table. */
  inTable: boolean
  /** The selection is in a textblock (Turn into applies). */
  inText: boolean
  /** The block kind "Turn into…" marks as current (an id of `TURN_INTO`), or `null`. */
  kind: string | null
  /** The table's first row is its header. */
  headerRow: boolean
  /** The marks on the selection. */
  marks: Record<FormatMark, boolean>
}

/** The menu's target for `editor`'s selection. */
export function menuTarget(editor: RichEditorSession): MenuTarget {
  const format = formatState(editor)
  const { head } = selectionRange(editor)
  const table = editor.findParentNode("table", head) as { node: RichNodeJSON } | null
  const firstRow = table?.node.content?.[0]?.content ?? []
  const kind = [...TURN_INTO].reverse().find((turn) => editor.isActive(turn.node, turn.attrs ?? null))?.id ?? null
  return {
    hasText: format.canFormat,
    inLink: format.href !== null,
    inTable: table !== null,
    inText: editor.selection.type === "text",
    kind,
    headerRow: firstRow.length > 0 && firstRow.every((cell) => cell.type === "tableHeader"),
    marks: format.active,
  }
}

/** The menu's entries for `target`. Ids: `mark:…`, `link`, `unlink`, `clear`, `table:…`, `insert`, `turn:…`, `duplicate`, `delete`. */
export function menuEntries(target: MenuTarget): MenuEntry[] {
  const entries: MenuEntry[] = []
  if (target.inLink) entries.push({ id: "link", label: "Edit link…", shortcut: "mod+k" }, { id: "unlink", label: "Remove link" })
  if (target.hasText) {
    entries.push({
      id: "format",
      label: "Format…",
      submenu: [
        ...FORMAT_MARKS.map((mark) => ({
          id: `mark:${mark}`,
          label: MARK_BUTTONS[mark].label,
          shortcut: MARK_BUTTONS[mark].shortcut,
          checked: target.marks[mark],
        })),
        { separator: true as const },
        { id: "link", label: target.inLink ? "Edit link…" : "Link…", shortcut: "mod+k" },
        { id: "clear", label: "Clear formatting" },
      ],
    })
  }
  if (target.inTable) {
    entries.push({
      id: "table",
      label: "Table…",
      submenu: [
        { id: "table:addRowBefore", label: "Insert row above" },
        { id: "table:addRowAfter", label: "Insert row below" },
        { id: "table:addColumnBefore", label: "Insert column left" },
        { id: "table:addColumnAfter", label: "Insert column right" },
        { separator: true as const },
        { id: "table:toggleHeaderRow", label: "Header row", checked: target.headerRow },
        { separator: true as const },
        { id: "table:deleteRow", label: "Delete row" },
        { id: "table:deleteColumn", label: "Delete column" },
        { id: "table:deleteTable", label: "Delete table", danger: true },
      ],
    })
  }
  if (entries.length) entries.push({ separator: true })
  entries.push({ id: "insert", label: "Insert block below…" })
  if (target.inText && !target.inTable) {
    entries.push({
      id: "turn",
      label: "Turn into…",
      submenu: TURN_INTO.map((turn) => ({ id: `turn:${turn.id}`, label: turn.label, checked: target.kind === turn.id })),
    })
  }
  entries.push({ id: "duplicate", label: "Duplicate block" }, { id: "delete", label: "Delete block", danger: true })
  return entries
}

/** A table's `columns` kept in step with a column command (main's `withTracks`): listed tracks gain `auto` or lose theirs. */
function keepTracks(editor: RichEditorSession, id: string, column: number, span: number): void {
  const table = editor.findParentNode("table") as { pos: number; node: RichNodeJSON } | null
  if (!table) return
  const columns = table.node.attrs?.columns
  const width = (table.node.content?.[0]?.content ?? []).reduce((sum, cell) => sum + Number(cell.attrs?.colspan ?? 1), 0)
  if (!Array.isArray(columns)) {
    editor.run(setNodeAttribute(table.pos, "columns", width))
    return
  }
  const tracks = columns.map(String)
  if (id === "addColumnBefore") tracks.splice(column, 0, "auto")
  else if (id === "addColumnAfter") tracks.splice(column + span, 0, "auto")
  else tracks.splice(column, span)
  editor.run(setNodeAttribute(table.pos, "columns", tracks))
}

/** The column the caret's cell starts at, and how many it spans. */
function cellColumn(editor: RichEditorSession): { column: number; span: number } {
  const { head } = selectionRange(editor)
  const row = editor.findParentNode("tableRow", head) as { pos: number; node: RichNodeJSON } | null
  if (!row) return { column: 0, span: 1 }
  let at = row.pos + 1
  let column = 0
  for (const cell of row.node.content ?? []) {
    const size = nodeSize(cell)
    const span = Number(cell.attrs?.colspan ?? 1)
    if (head < at + size) return { column, span }
    column += span
    at += size
  }
  return { column: 0, span: 1 }
}

/** What the host does for entries the editor can't do alone. */
export interface MenuHost {
  /** Opens the link editor for the selection. */
  editLink(): void
}

/** Runs entry `id` on the block at `pos`; whether it did something. */
export function runMenuEntry(editor: RichEditorSession, id: string, pos: number, host: MenuHost): boolean {
  const [group, name = ""] = id.split(":")
  switch (group) {
    case "mark":
      return editor.run(toggleFormat(name as FormatMark))
    case "link":
      host.editLink()
      return true
    case "unlink":
      return removeLink(editor)
    case "clear":
      return editor.run(clearFormatting())
    case "table": {
      const make = TABLE_COMMANDS[name]
      if (!make) return false
      const { column, span } = cellColumn(editor)
      const ran = editor.run(make())
      if (ran && /Column/.test(name)) keepTracks(editor, name, column, span)
      return ran
    }
    case "turn": {
      const turn = TURN_INTO.find((each) => each.id === name)
      return turn ? editor.run(chain([setTextSelection(editor.selection.anchor ?? pos, editor.selection.head ?? pos), turn.command])) : false
    }
    case "insert":
      return dispatch(editor, insertBlockBelow(editor.getJSON(), pos))
    case "duplicate":
      return dispatch(editor, duplicateBlock(editor.getJSON(), pos))
    case "delete":
      return dispatch(editor, deleteBlock(editor.getJSON(), pos))
    default:
      return false
  }
}

function dispatch(editor: RichEditorSession, tr: ReturnType<typeof deleteBlock>): boolean {
  if (!tr) return false
  editor.dispatch(tr)
  return true
}

/** The block a menu at `pos` acts on, for its label. */
export function blockKindAt(doc: RichNodeJSON, pos: number): string | undefined {
  return blockAt(doc, pos)?.node.type
}
