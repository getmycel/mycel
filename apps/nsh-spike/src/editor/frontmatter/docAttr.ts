// A document attribute (`template`, `defaultTemplateArgs`) set from the app:
// a step of its own (`docAttr`), undoable, that `setContent` never touches.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichEditorSession } from "nsh/base"

/** Sets attribute `attr` of the document to `value` (`null` clears it). */
export function setDocAttr(editor: RichEditorSession, attr: string, value: unknown): void {
  editor.dispatch({ steps: [{ stepType: "docAttr", attr, value }] })
}
