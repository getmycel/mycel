// The labels in a document as things `@key` can point at (`core/packages/editor/src/references.ts:
// documentLabels`): block `label` attributes (headings, math), raw blocks ending in `<label>`, a
// figure call with a label, and an inline `<label>` after a figure call in the same paragraph.
// Runs on the editor's JSON.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichNodeJSON } from "nsh/base"
import type { ReferenceTarget } from "./bibtex"

const LABEL = /<([\p{L}\p{N}_][\p{L}\p{N}_:.-]*)>\s*$/u
const INLINE_LABEL = /^<([\p{L}\p{N}_][\p{L}\p{N}_:.-]*)>$/u

/** Textblocks hold inline content; the walk stops there (after reading their inline labels). */
const TEXTBLOCKS = new Set(["paragraph", "heading", "title", "codeBlock"])
/** Atoms: nothing to walk into. */
const ATOMS = new Set(["mathBlock", "rawTypst", "functionCall", "image", "horizontalRule"])

/** What a labelled figure holds, from its call: `table(` makes it a table. */
function figureKind(source: string): "figure" | "table" {
  return /\btable\s*\(/.test(source) ? "table" : "figure"
}

/** A figure call's caption text, if it has a simple one. */
function caption(source: string): string {
  return /caption:\s*\[([^\]]*)\]/.exec(source)?.[1]?.trim() ?? ""
}

/** The text of a node, atoms left out. */
export function textOf(node: RichNodeJSON): string {
  if (node.type === "text") return node.text ?? ""
  return (node.content ?? []).map(textOf).join("")
}

type Arg = { name?: string | null; value: string }

/** The labels of `doc`, with where each block is (child indices from the root). */
export function documentLabels(doc: RichNodeJSON): ReferenceTarget[] {
  const targets: ReferenceTarget[] = []
  const walk = (node: RichNodeJSON, path: number[]) => {
    ;(node.content ?? []).forEach((child, index) => {
      const at = [...path, index]
      const label = typeof child.attrs?.label === "string" ? LABEL.exec(child.attrs.label)?.[1] : undefined
      if (label) {
        let kind: ReferenceTarget["kind"] = "label"
        let text = label
        if (child.type === "heading") [kind, text] = ["heading", textOf(child).trim()]
        else if (child.type === "mathBlock") [kind, text] = ["equation", "Equation"]
        else if ((child.type === "functionBlock" || child.type === "functionCall") && child.attrs?.name === "figure") {
          // `#figure(table(..), caption: [..]) <label>`: the call's source, rebuilt from its arguments.
          const args = Array.isArray(child.attrs.args) ? (child.attrs.args as Arg[]) : []
          const call = `#figure(${args.map((a) => (a.name ? `${a.name}: ${a.value}` : a.value)).join(", ")})`
          ;[kind, text] = [figureKind(call), caption(call) || label]
        }
        targets.push({ key: label, kind, text: text || label, detail: `<${label}>`, path: at })
      }
      if (child.type === "rawTypst") {
        const source = String(child.attrs?.source ?? "")
        const found = LABEL.exec(source)?.[1]
        if (found) {
          const kind = /#figure\s*\(/.test(source) ? figureKind(source) : "label"
          targets.push({ key: found, kind, text: caption(source) || found, detail: `<${found}>`, path: at })
        }
      } else if (TEXTBLOCKS.has(child.type)) {
        // `#figure(…) <label>` written inline: the label follows the figure.
        let previous = ""
        for (const inline of child.content ?? []) {
          const source = inline.type === "rawInline" ? String(inline.attrs?.source ?? "") : ""
          const found = INLINE_LABEL.exec(source.trim())?.[1]
          if (found) {
            const kind = /#figure\s*\(/.test(previous) ? figureKind(previous) : "label"
            targets.push({ key: found, kind, text: caption(previous) || found, detail: `<${found}>`, path: at })
          }
          if (inline.type === "rawInline") previous = source
          else if (inline.type !== "text" || inline.text?.trim()) previous = ""
        }
      } else if (child.content?.length && !ATOMS.has(child.type)) {
        walk(child, at)
      }
    })
  }
  walk(doc, [])
  return targets
}
