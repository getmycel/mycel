// Mycel's document schema for NSH's RichEditor: the same node and mark
// types, with the same attributes, as `packages/editor` gives Tiptap and
// `crates/doc-model` reads and writes, so a document goes from Typst to the
// editor and back without losing anything.
import {
  Bold,
  HorizontalRule,
  Italic,
  RichEditorPlugin,
  RichTableCell,
  RichTableHeader,
  StarterKit,
  Strike,
  TableKit,
  defineExtension,
  toggleMark,
  type RichExtension,
} from "nsh/base"
import { BOLD_RULES, ITALIC_RULES, typstInputRules } from "./typing"
import { SourceAtom } from "#components";

/** The block types every block attribute goes on. */
const BLOCK_TYPES = [
  "paragraph", "heading", "title", "bulletList", "orderedList", "listItem", "taskList", "taskItem",
  "blockquote", "codeBlock", "horizontalRule", "image", "mathBlock", "rawTypst", "functionBlock", "functionCall", "table",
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
    // The arguments of a heading or quote read from its call
    // (`#heading(numbering: none)[..]`, `#quote(attribution: ..)[..]`) as
    // `[{ name, value }]`, and a quote's one-line body (`inline`).
    { types: ["heading", "blockquote"], attributes: { args: { default: null, keepOnSplit: false } } },
    { types: ["blockquote"], attributes: { inline: { default: null } } },
    // `"line"` for a rule read as `#line(length: 100%)`, which it writes back.
    { types: ["horizontalRule"], attributes: { form: { default: null } } },
    // Typst code, as `50%`: not Tiptap's number of pixels.
    { types: ["image"], attributes: { width: { default: null } } },
    // A table's `columns:` (a count, or track sizes as Typst code) and its
    // other named arguments (`stroke`, `inset`, ..) as `[{ name, value }]`,
    // as `crates/doc-model/src/import/table.rs` reads them.
    { types: ["table"], attributes: { columns: { default: null }, args: { default: null } } },
    // Tiptap's link has these too, and the pages its editors wrote keep
    // them: NSH's link has `href` and `title` only, so without them a page
    // would lose them on its way through this editor (and open read-only).
    { types: ["link"], attributes: { target: { default: null }, rel: { default: null }, class: { default: null } } },
  ],
})

/**
 * Tiptap's tables, as the web app's `MycelTable`: Typst sizes the columns
 * (`columns:`), so a dragged width has no place in the source.
 */
const MycelTables = TableKit.configure({
  table: { resizable: false, allowTableNodeSelection: false },
  tableCell: false,
  tableHeader: false,
})

/**
 * A cell holding paragraphs only, what a Typst cell `[..]` holds here (the
 * web app's `MycelTableCell`). NSH's cells hold `block+`; `extend` replaces
 * the whole node spec, so this is all of it: the table role the table
 * commands find cells by, and the spans and width they read.
 */
function mycelCell(base: typeof RichTableCell | typeof RichTableHeader, role: "cell" | "header_cell", tag: string): RichExtension {
  return base.extend({
    node: {
      content: "paragraph+",
      isolating: true,
      tableRole: role,
      attrs: {
        colspan: { default: 1 },
        rowspan: { default: 1 },
        colwidth: { default: null },
        align: { default: null },
      },
      parseDOM: [{ tag }],
    },
  })
}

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


/**
 * Typst 0.15's title (core's `title`): `#title[..]` with its own text, or
 * `#title()` while it has none, over which the editor draws the title
 * `set document(title: ..)` gives (`Editor.vue`).
 */
const Title = defineExtension({
  name: "title",
  node: { group: "block", content: "inline*", defining: true },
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

/** Typst's typing shortcuts that run natively (`typing.ts` has the rest). */
const TypstTyping = defineExtension({
  name: "mycelTyping",
  addInputRules: () => typstInputRules(),
})

/** `*bold*` as in Typst, `Mod-b` as before. No paste rules: pasted Typst goes in through `paste.ts`, and Markdown's `*x*` is emphasis, where Typst's is strong. */
const TypstBold = Bold.extend({ addInputRules: () => [...BOLD_RULES], addPasteRules: () => [] })

/** `_emphasis_` as in Typst: a single `*` is bold. */
const TypstItalic = Italic.extend({ addInputRules: () => [...ITALIC_RULES], addPasteRules: () => [] })

/** Strikethrough on `Mod-Shift-x`: `Mod-Shift-s` is Save As (main's `MycelStrike`). */
const MycelStrike = Strike.extend({ addKeyboardShortcuts: () => ({ "Mod-Shift-x": toggleMark("strike") }) })

/** The divider, whose `---` is `typing.ts`'s: NSH's rule would split a table around it. */
const MycelHorizontalRule = HorizontalRule.extend({ addInputRules: () => [] })

/** The keys of the decorations the app sets on a document (`editor.setDecorations` needs a plugin of each). */
export const DECORATION_KEYS = ["mycelReveal", "mycelDiagnostics", "mycelHeadingLook", "mycelBlockGap"] as const

/** A plugin per decoration key: the revealed block's flash, the compile's problems on their blocks, the headings' looks, the room between blocks. */
const MycelDecorations = defineExtension({
  name: "mycelDecorations",
  addProseMirrorPlugins: () => DECORATION_KEYS.map((key) => new RichEditorPlugin(key)),
})

/** The editor's extensions. */
/** What `mycelExtensions` is told of the editor it is for. */
export interface MycelExtensionOptions {
  /** The editor's context (`editorContext.ts`), which its atoms' node views find by this id. */
  editorId?: string
}

export function mycelExtensions(options: MycelExtensionOptions = {}): RichExtension[] {
  // The atoms' node views find their editor's context through their options.
  const atom = (ext: RichExtension) => (options.editorId ? ext.configure({ editorId: options.editorId }) : ext)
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
      // Typst's typing shortcuts below.
      bold: false,
      italic: false,
      strike: false,
      horizontalRule: false,
      // Inline only: Mycel's images are blocks.
      image: false,
      link: { openOnClick: false, autolink: false },
    }),
    TypstBold,
    TypstItalic,
    MycelStrike,
    MycelHorizontalRule,
    TypstTyping,
    callMark("color", { color: { default: null } }),
    callMark("highlight", { fill: { default: null } }),
    callMark("smallcaps"),
    callMark("sub"),
    callMark("super"),
    atom(sourceAtom("mathBlock", "src", false)),
    atom(sourceAtom("mathInline", "src", true)),
    atom(sourceAtom("rawTypst", "source", false)),
    atom(sourceAtom("rawInline", "source", true)),
    Title,
    FunctionBlock,
    atom(FunctionCall),
    atom(MycelImage),
    MycelTables,
    mycelCell(RichTableCell, "cell", "td"),
    mycelCell(RichTableHeader, "header_cell", "th"),
    MycelAttributes,
    MycelDecorations,
  ]
}
