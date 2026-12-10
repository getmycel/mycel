// What the format bubble and the link bubble show and do, as
// `core/packages/editor/src/format.ts` and `apps/web/src/composables/useFormatBubble.ts`
// do for Tiptap: the marks on the selection, its link and colour, and the
// commands that change them.
import {
  chain,
  command,
  setTextSelection,
  toggleMark,
  unsetMark,
  type RichCommand,
  type RichEditorSession,
} from "nsh/base"

/** The marks the bubble toggles, in its order. */
export const FORMAT_MARKS = ["bold", "italic", "underline", "strike", "highlight", "code"] as const
export type FormatMark = (typeof FORMAT_MARKS)[number]

/** Each mark's button: its name, shortcut and icon. */
export const MARK_BUTTONS: Record<FormatMark, { label: string; shortcut?: string; icon: FormatIcon }> = {
  bold: { label: "Bold", shortcut: "mod+b", icon: "bold" },
  italic: { label: "Italic", shortcut: "mod+i", icon: "italic" },
  underline: { label: "Underline", shortcut: "mod+u", icon: "underline" },
  strike: { label: "Strikethrough", shortcut: "mod+shift+x", icon: "strike" },
  highlight: { label: "Highlight", icon: "highlight" },
  code: { label: "Code", shortcut: "mod+e", icon: "code" },
}
type FormatIcon = "bold" | "italic" | "underline" | "strike" | "highlight" | "code"

/** The format bubble's buttons in order, as the keyboard walks them (Alt+F10): the marks, the colour menu, the link. */
export const FORMAT_BUTTONS = [...FORMAT_MARKS, "color", "link"] as const
export type FormatButton = (typeof FORMAT_BUTTONS)[number]
/** The link bubble's buttons in order. */
export const LINK_BUTTONS = ["open", "edit", "remove"] as const
export type LinkButton = (typeof LINK_BUTTONS)[number]

/** Typst's named colours, in the order the colour menu offers them (main's `TYPST_COLORS`). */
export const TYPST_COLORS = [
  "black", "gray", "silver", "white", "navy", "blue", "aqua", "teal", "eastern", "purple",
  "fuchsia", "maroon", "red", "orange", "yellow", "olive", "green", "lime",
] as const

/** What the selection looks like, for the bubbles. */
export interface FormatState {
  /** Text is selected (not a node, not empty) where marks are allowed. */
  canFormat: boolean
  /** The marks on the selection. */
  active: Record<FormatMark, boolean>
  /** The link at the selection or caret, or `null`. */
  href: string | null
  /** The `#text(fill)` colour on the selection, or `null`. */
  color: string | null
}

/** The selection's format, read from `editor`. */
export function formatState(editor: RichEditorSession): FormatState {
  const selection = editor.selection
  const from = Math.min(selection.anchor ?? 0, selection.head ?? 0)
  const to = Math.max(selection.anchor ?? 0, selection.head ?? 0)
  const inCode = editor.isActive("codeBlock")
  const canFormat = editor.isEditable && selection.type === "text" && from !== to && !inCode
  const active = Object.fromEntries(FORMAT_MARKS.map((mark) => [mark, editor.isActive(mark)])) as Record<FormatMark, boolean>
  const href = (editor.getAttributes("link") as { href?: unknown } | null)?.href
  const color = (editor.getAttributes("color") as { color?: unknown } | null)?.color
  return {
    canFormat,
    active,
    href: editor.isActive("link") && typeof href === "string" ? href : null,
    color: typeof color === "string" ? color : null,
  }
}

/** The command toggling `mark` (a highlight takes Typst's default fill). */
export function toggleFormat(mark: FormatMark): RichCommand {
  return toggleMark(mark)
}

/** The command colouring the selection with `color`, or taking its colour off with `null`. */
export function setColor(color: string | null): RichCommand {
  return color ? chain([unsetMark("color"), toggleMark("color", { color })]) : unsetMark("color")
}

/**
 * A typed address as a link: a bare host gets `https://`, an e-mail address
 * `mailto:`; anchors, paths and other schemes stay (the link mark refuses
 * unsafe ones). Main's `normalizeHref`.
 */
export function normalizeHref(input: string): string {
  const href = input.trim()
  if (!href) return ""
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("#") || href.startsWith("/")) return href
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(href)) return `mailto:${href}`
  return `https://${href}`
}

/** The range a link edit applies to: the selection, or the whole link at the caret. */
export function linkRange(editor: RichEditorSession): { from: number; to: number } | null {
  const selection = editor.selection
  const from = Math.min(selection.anchor ?? 0, selection.head ?? 0)
  const to = Math.max(selection.anchor ?? 0, selection.head ?? 0)
  if (from !== to) return { from, to }
  const range = editor.getMarkRange(from, "link") as { from: number; to: number } | null
  return range && range.from !== range.to ? range : null
}

/**
 * Sets the link on the selection (or the link at the caret) to `input`, or
 * removes it when `input` is empty, the caret after it; whether it changed.
 */
export function applyLink(editor: RichEditorSession, input: string): boolean {
  const range = linkRange(editor)
  if (!range) return false
  const href = normalizeHref(input)
  const select = setTextSelection(range.from, range.to)
  if (!href) return editor.run(chain([select, unsetMark("link")]))
  return editor.run(chain([select, unsetMark("link"), command("setLink", { href }), setTextSelection(range.to)]))
}

/** Removes the link at the selection or caret; whether it did. */
export function removeLink(editor: RichEditorSession): boolean {
  return applyLink(editor, "")
}

/** Takes every mark off the selection (Clear formatting). */
export function clearFormatting(): RichCommand {
  return command("unsetAllMarks")
}
