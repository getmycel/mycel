<script setup lang="ts">
// A document in Mycel's block editor, as the editor's document JSON.
// `content` is read once, when the editor is made; `ready` reports the
// document as the editor shows it then (its schema may have filled in
// defaults), and every edit reports the document.
import { RichEditor, createRichEditor } from "nsh/base"
import { watch } from "vue"
import { mycelExtensions } from "./schema"
import { watchTypedRules } from "./typing"

const props = withDefaults(defineProps<{ content: string; editable?: boolean }>(), { editable: true })
const emit = defineEmits<{ change: [blocks: string]; ready: [blocks: string] }>()

const editor = createRichEditor({
  extensions: mycelExtensions(),
  content: props.content,
  format: "json",
  editable: props.editable,
})

/**
 * What the empty paragraph with the caret suggests (main's `empty-line.ts`):
 * only that one, at the top level, so never in a table cell. By type, as
 * `placeholder` alone shows in an empty document only.
 */
const EMPTY_LINE_HINT = "Type / for blocks, # for Typst functions"

const blocks = () => JSON.stringify(editor.getJSON())
editor.on("revision", () => emit("change", blocks()))
watchTypedRules(editor)
// After setup, once whoever made this listens.
queueMicrotask(() => emit("ready", blocks()))
watch(
  () => props.editable,
  (editable) => editor.setEditable(editable ?? true),
)

const classes = {
  content: "px-10 py-8",
  nodes: {
    heading: "font-bold text-foreground mt-4",
    "heading[level=1]": "text-3xl",
    "heading[level=2]": "text-2xl",
    "heading[level=3]": "text-xl",
    paragraph: "text-base text-foreground leading-relaxed",
    bulletList: "pl-6",
    orderedList: "pl-6",
    taskList: "pl-6",
    blockquote: "border-l-4 border-border pl-4 text-muted-foreground",
    codeBlock: "font-mono text-sm bg-muted p-3 rounded-md",
    functionBlock: "border border-border rounded-md p-3",
  },
  marks: {
    bold: "font-bold",
    italic: "italic",
    underline: "underline",
    strike: "line-through",
    code: "font-mono bg-muted",
    link: "text-primary underline",
    smallcaps: "uppercase text-sm",
  },
  listMarker: "text-muted-foreground",
  taskCheckbox: "mt-1 mr-2 size-4 rounded border border-muted-foreground checked:bg-primary checked:border-primary",
  taskCheckmark: "text-primary-foreground",
}
</script>

<template>
  <RichEditor
    :editor="editor"
    :classes="classes"
    :placeholders="{ paragraph: EMPTY_LINE_HINT }"
    testID="editor"
    class="flex-1"
  />
</template>
