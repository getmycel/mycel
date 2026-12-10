// What the block editor gets beyond its core, in one place so `Editor.vue`
// touches it once: the block menu's extra items and triggers (the template's
// functions, plugin commands, Image, `@` references, `[[` page links), and the
// per-editor state the front matter and the Template options dialog read.
// Each feature lives in its own folder (`refs/`, `links/`, `frontmatter/`,
// `images/`, `insert/`); this wires them to one editor.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichEditorSession, RichExtension } from "nsh/base"
import { notify } from "../dialogs/toasts"
import { createTemplateState, type TemplateState } from "./frontmatter/templateState"
import { createPageLinks, type PageLinks } from "./links/controller"
import { createReferences, type References } from "./refs/controller"
import type { EditorContext } from "./editorContext"
import { templateFunctionItem } from "./insert/items"
import { pluginItems } from "./insert/plugins"
import { imageItem } from "./images/items"
import type { SlashOptions } from "./menus"
import type { SlashItem } from "./slash"

/** What one editor's extras need to know of where it is. */
export interface ExtrasContext {
  /** The page the editor shows; `null` for a file or without one. */
  pageId: () => string | null
  /** The editor's context (`editorContext.ts`), where its atoms find the references. */
  editor: EditorContext
}

export interface EditorExtras {
  /** Goes into the editor's extensions (the plugins its decorations belong to). */
  readonly extensions: RichExtension[]
  /** For `createSlashMenu`. */
  readonly slash: SlashOptions
  /** Starts following `editor`: call once, right after it is made. */
  attach(editor: RichEditorSession): void
  /** References: the `@` menu and what `@key` chips show. */
  readonly refs: References
  /** Page links: the `[[` menu, missing marks, opening a page. */
  readonly links: PageLinks
  /** The template state, once attached. */
  readonly template: TemplateState
}

/** The extras of one editor. */
export function createEditorExtras(context: ExtrasContext): EditorExtras {
  const links = createPageLinks({ pageId: context.pageId })
  // A source added writes the page's `.bib`: one of its files changed.
  const refs = createReferences({ pageId: context.pageId, filesChanged: () => context.editor.files.value++ })
  context.editor.refs = refs
  let template: TemplateState | undefined

  const extra = (): readonly SlashItem[] => {
    const state = template
    const functions = state?.template.value ? state.offered.value.map((fn) => templateFunctionItem(fn, state.template.value?.module)) : []
    return [imageItem({ pageId: context.pageId, report: (message) => notify(message, true) }), ...functions, ...pluginItems()]
  }

  return {
    slash: { extra, triggers: [links.trigger, refs.trigger] },
    refs,
    links,
    extensions: [links.extension],
    attach(editor) {
      template = createTemplateState(editor)
      links.attach(editor)
      refs.attach(editor)
    },
    get template() {
      if (!template) throw new Error("the extras aren't attached to an editor yet")
      return template
    },
  }
}
