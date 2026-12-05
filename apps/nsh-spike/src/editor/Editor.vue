<script setup lang="ts">
// A document in Mycel's block editor: Typst in, Typst out. `source` is read
// once, when the editor is made; every edit reports the document's Typst.
import { RichEditor, createRichEditor } from "nsh/base"
import { Typst } from "mycel-native"
import { mycelExtensions } from "./schema"

const props = defineProps<{ source: string }>()
const emit = defineEmits<{ change: [source: string] }>()

const editor = createRichEditor({
  extensions: mycelExtensions(),
  content: Typst.toBlocks(props.source),
  format: "json",
})

editor.on("revision", () => {
  emit("change", Typst.toTypst(JSON.stringify(editor.getJSON())))
})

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
  <RichEditor :editor="editor" :classes="classes" testID="editor" class="flex-1" />
</template>
