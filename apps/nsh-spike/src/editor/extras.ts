// What the block editor gets beyond its core, in one place so `Editor.vue`
// touches it once: the block menu's extra items and triggers (the template's
// functions, plugin commands, Image, `@` references, `[[` page links), and the
// per-editor state the front matter and the Template options dialog read.
// Each feature lives in its own folder (`refs/`, `links/`, `frontmatter/`,
// `images/`, `insert/`); this wires them to one editor.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichEditorSession } from "nsh/base"
import { createTemplateState, type TemplateState } from "./frontmatter/templateState"
import { templateFunctionItem } from "./insert/items"
import { pluginItems } from "./insert/plugins"
import type { SlashOptions } from "./menus"
import type { SlashItem } from "./slash"

/** What one editor's extras need to know of where it is. */
export interface ExtrasContext {
  /** The page the editor shows; `null` for a file or without one. */
  pageId: () => string | null
}

export interface EditorExtras {
  /** For `createSlashMenu`. */
  readonly slash: SlashOptions
  /** Starts following `editor`: call once, right after it is made. */
  attach(editor: RichEditorSession): void
  /** The template state, once attached. */
  readonly template: TemplateState
}

/** The extras of one editor. */
export function createEditorExtras(context: ExtrasContext): EditorExtras {
  let template: TemplateState | undefined

  const extra = (): readonly SlashItem[] => {
    const state = template
    const functions = state?.template.value ? state.offered.value.map((fn) => templateFunctionItem(fn, state.template.value?.module)) : []
    return [...functions, ...pluginItems()]
  }

  return {
    slash: { extra, triggers: [] },
    attach(editor) {
      template = createTemplateState(editor)
    },
    get template() {
      if (!template) throw new Error("the extras aren't attached to an editor yet")
      return template
    },
  }
}
