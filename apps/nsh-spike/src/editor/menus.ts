// The editor's menus that follow its state: the block menu (`/`, `#`) and
// what the bubbles read. One tick per change of the editor, so computeds
// over the session (`isActive`, the selection) read it fresh.
import { setNodeAttribute, type RichEditorSession } from "nsh/base"
import { shallowRef, type Ref } from "nsh-vue"
import {
  menuOf,
  moveActive,
  slashCommand,
  slashMenu,
  slashPlugin,
  slashText,
  type SlashItem,
  type SlashState,
  type SlashTrigger,
} from "./slash"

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
  /** Keeps the menu closed while the text is `text` or grows from it: for an item that puts its typed text back (a cancelled dialog). */
  suppress(text: string): void
}

/** What else the block menu offers: more items, and more triggers for the same list. */
export interface SlashOptions {
  /** Items after the built-in blocks, read each time the menu opens or its query changes. */
  extra?: () => readonly SlashItem[]
  /** Other texts that open the menu (`@`, `[[`), tried when the paragraph holds no `/` or `#` query. */
  triggers?: readonly SlashTrigger[]
}

/** A block menu, for one editor. */
export function createSlashMenu(options: SlashOptions = {}): SlashMenu {
  const state = shallowRef<SlashState | undefined>(undefined)
  let editor: RichEditorSession | undefined
  /** The text Escape closed the menu at: it stays closed while the query grows from it. */
  let dismissed: string | undefined
  /** The text the open menu's query is in, for `dismiss`. */
  let queryText: string | undefined

  const plugin = slashPlugin((key) => {
    const open = state.value
    if (!open) return
    if (key === "ArrowDown" || key === "ArrowUp") state.value = moveActive(open, key === "ArrowDown" ? 1 : -1)
    else if (key === "Escape") menu.dismiss()
    else menu.choose(open.active)
  })

  function refresh() {
    if (!editor) return
    let found = slashText(editor)
    let items: readonly SlashItem[] | undefined
    if (!found) {
      for (const trigger of options.triggers ?? []) {
        const there = trigger.find(editor)
        if (!there) continue
        found = there
        items = trigger.items(there)
        break
      }
    }
    queryText = found?.text
    if (!found || (dismissed !== undefined && !found.text.startsWith(dismissed))) dismissed = undefined
    state.value =
      found && dismissed === undefined
        ? items
          ? menuOf(found, items, state.value)
          : slashMenu(found, editor.getJSON(), state.value, options.extra?.())
        : undefined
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
      if (item.run) item.run(editor, { from: open.from, to: open.to }, menu)
      else editor.run(slashCommand(item, open.from, open.to))
      if (item.id === "table") {
        // `columns: 3`, as the table imports from Typst (main sets it too).
        const table = editor.findParentNode("table") as { pos: number } | null
        if (table) editor.run(setNodeAttribute(table.pos, "columns", 3))
      }
      editor.focus()
      refresh()
    },
    suppress(text) {
      dismissed = text
      state.value = undefined
      plugin.capturing = false
    },
    dismiss() {
      dismissed = queryText
      state.value = undefined
      plugin.capturing = false
    },
  }
  return menu
}

