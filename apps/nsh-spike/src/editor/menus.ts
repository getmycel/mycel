// The editor's menus that follow its state: the block menu (`/`, `#`) and
// what the bubbles read. One tick per change of the editor, so computeds
// over the session (`isActive`, the selection) read it fresh.
import { setNodeAttribute, type RichEditorSession } from "nsh/base"
import { shallowRef, type Ref } from "nsh-vue"
import { moveActive, slashCommand, slashMenu, slashPlugin, slashText, type SlashState } from "./slash"

/** A number that changes with every transaction, selection change, focus and blur of `editor`. */
export function editorTick(editor: RichEditorSession): Ref<number> {
  const tick = shallowRef(0)
  for (const event of ["transaction", "selectionUpdate", "focus", "blur"]) editor.on(event, () => (tick.value += 1))
  return tick
}

/** The block menu of one editor: its plugin goes in the editor's extensions, then `attach` it. */
export interface SlashMenu {
  readonly plugin: ReturnType<typeof slashPlugin>
  /** The open menu, or `undefined`. */
  readonly state: Ref<SlashState | undefined>
  /** Follows `editor`'s caret from now on. */
  attach(editor: RichEditorSession): void
  /** Inserts item `index` in place of the query. */
  choose(index: number): void
  /** Closes the menu, keeping the text (Escape). */
  dismiss(): void
}

/** A block menu, for one editor. */
export function createSlashMenu(): SlashMenu {
  const state = shallowRef<SlashState | undefined>(undefined)
  let editor: RichEditorSession | undefined
  /** The text Escape closed the menu at: it stays closed while the query grows from it. */
  let dismissed: string | undefined

  const plugin = slashPlugin((key) => {
    const open = state.value
    if (!open) return
    if (key === "ArrowDown" || key === "ArrowUp") state.value = moveActive(open, key === "ArrowDown" ? 1 : -1)
    else if (key === "Escape") menu.dismiss()
    else menu.choose(open.active)
  })

  function refresh() {
    if (!editor) return
    const found = slashText(editor)
    if (!found || (dismissed !== undefined && !found.text.startsWith(dismissed))) dismissed = undefined
    state.value = found && dismissed === undefined ? slashMenu(found, editor.getJSON(), state.value) : undefined
    plugin.capturing = state.value !== undefined
  }

  const menu: SlashMenu = {
    plugin,
    state,
    attach(session) {
      editor = session
      for (const event of ["transaction", "selectionUpdate", "focus"]) session.on(event, refresh)
      refresh()
    },
    choose(index) {
      const open = state.value
      const item = open?.items[index]
      if (!editor || !open || !item) return
      editor.run(slashCommand(item, open.from, open.to))
      if (item.id === "table") {
        // `columns: 3`, as the table imports from Typst (main sets it too).
        const table = editor.findParentNode("table") as { pos: number } | null
        if (table) editor.run(setNodeAttribute(table.pos, "columns", 3))
      }
      editor.focus()
      refresh()
    },
    dismiss() {
      const found = editor && slashText(editor)
      dismissed = found?.text
      state.value = undefined
      plugin.capturing = false
    },
  }
  return menu
}

