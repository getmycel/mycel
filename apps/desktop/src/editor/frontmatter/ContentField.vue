<script setup lang="ts">
// A template argument that takes content (`abstract: [...]`), edited as rich
// text in a small editor of its own with the document's schema. The markup is
// imported and written back through Typst, the same as the main document.
// Writes 400 ms after typing stops, and at once when the field goes away.
// (`apps/web/src/components/editor/ContentField.vue`.)
import { View } from "nsh"
import { RichEditor, createRichEditor } from "nsh/base"
import { onUnmounted, watch } from "vue"
import { mycelExtensions } from "../schema"
import { contentToDoc, debounced, docToContent } from "./content"

const props = defineProps<{
  /** The argument as Typst code, e.g. `[This thesis examines …]`. */
  value: string
  label: string
  testID?: string
}>()
const emit = defineEmits<{ change: [value: string] }>()

const SAVE_DELAY = 400
/** The value last loaded or written, so our own changes aren't loaded again. */
let current = props.value

const editor = createRichEditor({ extensions: mycelExtensions(), content: contentToDoc(props.value), format: "json" })

function save() {
  const value = docToContent(editor.getJSON())
  if (value === current) return
  current = value
  emit("change", value)
}
const later = debounced(save, SAVE_DELAY)
// Selection moves also make a revision: only a changed document is a change.
let seen = JSON.stringify(editor.getJSON())
editor.on("revision", () => {
  const now = JSON.stringify(editor.getJSON())
  if (now === seen) return
  seen = now
  later.schedule()
})

/** Another change of the argument (undo, the options dialog) replaces what the field shows. */
function reload(value: string) {
  if (value === current) return
  current = value
  editor.setContent(contentToDoc(value), "json")
  seen = JSON.stringify(editor.getJSON())
}
watch(() => props.value, reload)

onUnmounted(() => later.flush())

const classes = {
  nodes: {
    paragraph: "text-base text-foreground leading-relaxed",
    bulletList: "pl-6",
    orderedList: "pl-6",
    codeBlock: "font-mono text-sm bg-muted p-3 rounded-md",
  },
  marks: { bold: "font-bold", italic: "italic", code: "font-mono bg-muted", link: "text-primary underline" },
}
</script>

<template>
  <View class="rounded-(--radius) border border-input bg-card px-3 py-1">
    <RichEditor :testID="props.testID" :editor="editor" :classes="classes" :accessibilityLabel="props.label" />
  </View>
</template>
