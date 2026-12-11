// Pasting Typst source, as `core/packages/editor/src/typst-paste.ts`: plain
// text that reads as Typst markup goes in as blocks (headings, lists, math,
// calls) instead of as literal text. Mod-Shift-V pastes the clipboard as
// plain text.
//
// The import runs in Rust (`Typst.toBlocks`) and answers at once, so the
// blocks go in within the paste itself, one undo step, where main waits for
// its engine.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { Clipboard } from "nsh"
import { RichEditorPlugin, type RichEditorSession, type RichNodeJSON } from "nsh/base"
import { Typst } from "mycel-native"
import { selectionRange } from "./selection"

/**
 * Whether pasted plain text reads as Typst markup rather than prose: a line
 * starting with a heading, list, term or code marker (`= `, `- `, `+ `,
 * `/ `, `#`), display math, a raw block, or inline markup that Typst would
 * interpret (`*bold*`, `$x$`, `#fn(..)`, `<label>`). Main's, as it is.
 */
export function looksLikeTypst(text: string): boolean {
  if (/^(?:={1,6}|[-+/]) \S/m.test(text)) return true
  if (/^#[a-z]/m.test(text) || /^```/m.test(text) || /^\$ .*\$$/m.test(text)) return true
  if (/(?:^|\s)#[a-z][\w-]*[([.]/i.test(text)) return true
  if (/(?:^|[\s(])\*[^*\s](?:[^*\n]*[^*\s])?\*(?=$|[\s.,;:!?)])/m.test(text)) return true
  if (/(?:^|[\s(])\$[^$\s](?:[^$\n]*[^$\s])?\$(?=$|[\s.,;:!?)])/m.test(text)) return true
  return /<[a-z][\w:-]*>(?:\s|$)/m.test(text)
}

/** The blocks Typst source `text` reads as, or `null` when the import fails or reads nothing. */
export function typstBlocks(text: string): RichNodeJSON[] | null {
  try {
    const doc = JSON.parse(Typst.toBlocks(text)) as { content?: RichNodeJSON[] }
    return doc.content?.length ? doc.content : null
  } catch (error) {
    console.warn("pasted Typst didn't import", error)
    return null
  }
}

/** Whether the selection is where text stays literal: a code block or inline code. */
function inCode(editor: RichEditorSession): boolean {
  const { from } = selectionRange(editor)
  const at = editor.resolve(from) as { parent?: string }
  return at.parent === "codeBlock" || editor.isActive("code")
}

/**
 * The plugin for `editor` (set later, as the plugin is made before the
 * editor): Typst source pasted as blocks, and Mod-Shift-V as plain text.
 */
export function createTypstPaste(): { plugin: RichEditorPlugin; attach(editor: RichEditorSession): void } {
  let editor: RichEditorSession | null = null
  const plugin = new RichEditorPlugin("mycelTypstPaste")
    .handlePaste((_slice, clipboard) => {
      // HTML comes from a richer source, whose structure the schema's rules read.
      if (!editor || clipboard.html || !clipboard.text.trim() || inCode(editor) || !looksLikeTypst(clipboard.text)) return false
      const blocks = typstBlocks(clipboard.text)
      return blocks !== null && editor.insertContent(blocks, "json")
    })
    .captureKeys(["Mod-Shift-v"], () => {
      const target = editor
      if (!target) return
      void Clipboard.readText().then(
        (text) => void (text && target.pasteText(text)),
        (error: unknown) => console.warn("couldn't read the clipboard", error),
      )
    })
  plugin.capturing = true
  return {
    plugin,
    attach(next) {
      editor = next
    },
  }
}
