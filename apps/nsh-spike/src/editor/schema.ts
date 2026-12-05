// Mycel's document schema for NSH's RichEditor: the same node and mark
// types, with the same attributes, as `packages/editor` gives Tiptap and
// `crates/doc-model` reads and writes, so a document goes from Typst to the
// editor and back without losing anything.
import { StarterKit, defineExtension, type RichExtension } from "nsh/base"
import SourceAtom from "./SourceAtom"

/** The block types every block attribute goes on. */
const BLOCK_TYPES = [
  "paragraph", "heading", "bulletList", "orderedList", "listItem", "taskList", "taskItem",
  "blockquote", "codeBlock", "horizontalRule", "image", "mathBlock", "rawTypst", "functionBlock", "functionCall",
]

/** `id`, `tight` and `label` on every block, and the document's template. */
const MycelAttributes = defineExtension({
  name: "mycelAttributes",
  addGlobalAttributes: () => [
    {
      types: BLOCK_TYPES,
      attributes: {
        // Unique per block: Enter must not copy them onto the new block.
        id: { default: null, keepOnSplit: false },
        tight: { default: null },
        label: { default: null, keepOnSplit: false },
      },
    },
    { types: ["doc"], attributes: { template: { default: null }, defaultTemplateArgs: { default: null } } },
    // Typst code, as `50%`: not Tiptap's number of pixels.
    { types: ["image"], attributes: { width: { default: null } } },
  ],
})

/** A mark Typst writes as a call around text (`#smallcaps[..]`). */
function callMark(name: string, attrs: Record<string, unknown> = {}): RichExtension {
  return defineExtension({ name, mark: { attrs, excludes: "" } })
}

/** An atom whose source is Typst, shown by `SourceAtom`. */
function sourceAtom(name: string, attr: "src" | "source", inline: boolean): RichExtension {
  return defineExtension({
    name,
    node: inline
      ? { group: "inline", inline: true, atom: true, attrs: { [attr]: { default: "" } } }
      : { group: "block", atom: true, attrs: { [attr]: { default: "" } } },
    addNodeView: () => SourceAtom,
  })
}

/** An image block (`#image("pic.png", alt: "..", width: 50%)`), as the web
 * app's `MycelImage`: a block atom, where StarterKit's image is inline. Its
 * `width` comes from `MycelAttributes`. */
const MycelImage = defineExtension({
  name: "image",
  node: {
    group: "block",
    atom: true,
    draggable: true,
    attrs: { src: { default: "" }, alt: { default: null }, title: { default: null } },
  },
  addNodeView: () => SourceAtom,
})

/** A call to a (package) function with a body of blocks: `#theorem[..]`. */
const FunctionBlock = defineExtension({
  name: "functionBlock",
  node: {
    group: "block",
    content: "block*",
    defining: true,
    attrs: { name: { default: "" }, args: { default: [] }, hasBody: { default: false }, inline: { default: null } },
  },
})

/** A call without a body (`#repo-card("typst/typst")`): Mycel's `functionBlock`
 * with `hasBody: false`, an atom in the editor so a node view shows it
 * (`ext/mycel-native` maps it on the way in and out). */
const FunctionCall = defineExtension({
  name: "functionCall",
  node: {
    group: "block",
    atom: true,
    attrs: { name: { default: "" }, args: { default: [] }, hasBody: { default: false }, inline: { default: null } },
  },
  addNodeView: () => SourceAtom,
})

/** The editor's extensions. */
export function mycelExtensions(): RichExtension[] {
  return [
    StarterKit.configure({
      // Mycel's own, with Typst's attributes and names.
      highlight: false,
      subscript: false,
      superscript: false,
      textStyle: false,
      textAlign: false,
      typography: false,
      trailingNode: false,
      // Inline only: Mycel's images are blocks.
      image: false,
      link: { openOnClick: false, autolink: false },
    }),
    callMark("color", { color: { default: null } }),
    callMark("highlight", { fill: { default: null } }),
    callMark("smallcaps"),
    callMark("sub"),
    callMark("super"),
    sourceAtom("mathBlock", "src", false),
    sourceAtom("mathInline", "src", true),
    sourceAtom("rawTypst", "source", false),
    sourceAtom("rawInline", "source", true),
    FunctionBlock,
    FunctionCall,
    MycelImage,
    MycelAttributes,
  ]
}
