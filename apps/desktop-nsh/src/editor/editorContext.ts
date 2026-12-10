// What one block editor shares with its atoms' node views. A node view gets
// its extension's options but no Vue context (provide/inject don't reach node
// views in nsh-vue), and its `props.editor` is a new wrapper on each read, so
// it can't key a map. Each editor opens a context here and puts its id in its
// atom extensions' options (`mycelExtensions({ editorId })`); a node view finds
// the context by that id (`contextOf`).
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { ref, shallowRef, type Ref } from "nsh-vue"
import { NO_LOOKS, type Looks } from "./looks"
import type { References } from "./refs/controller"

/** One editor's share, filled in by the parts that have it. */
export interface EditorContext {
  /** Its references: what `@key` chips show (`extras.ts`). */
  refs?: References
  /** What its pane's last compile drew of its blocks and found wrong in them (`followLooks.ts`). */
  looks: Ref<Looks>
  /** The editor zoom (1 is 100%): what the text, headings and rendered blocks scale by (`zoom.ts`). */
  zoom: Ref<number>
  /** Shows an image block's `src`: a URL to draw, `undefined` when there is none (`images/imageFiles.ts`). */
  resolveImage?: (src: string) => Promise<string | undefined>
  /** The document column's width in points at the editor's scale, 0 while unknown: rendered blocks are laid out to it (`oneColumn.ts`). */
  column: Ref<number>
  /** Bumped when the page's files change, so images resolve again. */
  files: Ref<number>
}

const contexts = new Map<string, EditorContext>()
let next = 0

/** A new editor's context: `id` goes in `mycelExtensions`; `close` when the editor goes. */
export function openEditorContext(): { id: string; context: EditorContext; close(): void } {
  const id = `editor${++next}`
  const context: EditorContext = { looks: shallowRef(NO_LOOKS), zoom: ref(1), column: ref(0), files: ref(0) }
  contexts.set(id, context)
  return { id, context, close: () => contexts.delete(id) }
}

/** The context of the editor a node view is in, from its extension's options; `undefined` for an editor without one. */
export function contextOf(props: { extension: { options: Record<string, unknown> } }): EditorContext | undefined {
  const id = props.extension.options.editorId
  return typeof id === "string" ? contexts.get(id) : undefined
}
