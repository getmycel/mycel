<script setup lang="ts">
// The shown document's Typst source in a code editor (the web app's
// `SourceEditor.vue`): line numbers, the engine's highlighting, undo of its
// own, Tab indents, and the last compile's errors underlined. It starts from
// the source mode's `initial` text and owns it from then on, reporting each
// change; edits made elsewhere and jumps from the preview come in through the
// sink it gives the source mode.
import type { EditorRef } from "nsh/base"
import { computed, onUnmounted } from "vue"
import CodeEditor from "../ui/CodeEditor.vue"
import { editorDiagnostics } from "./diagnostics"
import type { SourceMode } from "./sourceMode"
import type { TextEdit } from "./sync"
import { PositionMap } from "./text"
import { useTypstHighlight } from "./useTypstHighlight"

const props = defineProps<{ mode: SourceMode; label: string }>()

let editor: EditorRef | undefined
/** The text as the editor has it: typed, or with an edit from elsewhere already applied. */
let text = props.mode.initial.value

const highlighting = useTypstHighlight(() => props.mode.text.value)
const diagnostics = computed(() =>
  editorDiagnostics(props.mode.diagnostics.value, props.mode.compiled.value || props.mode.text.value),
)
/** The highlighting, and a mark in the gutter beside each line with a problem (the web app's lint gutter). */
const decorations = computed(() => [
  ...highlighting.value,
  ...diagnostics.value.map((d) => ({
    range: d.range,
    gutter: { class: d.severity === "error" ? "bg-destructive" : "bg-warn" },
  })),
])

function changed(value: string) {
  // An edit from elsewhere coming back: it is in the source mode already.
  if (value === text) return
  text = value
  props.mode.changed(value)
}

function applyEdit(edit: TextEdit) {
  const map = new PositionMap(text)
  editor?.edit([{ range: map.range(edit.from, edit.to), text: edit.insert }])
  text = text.slice(0, edit.from) + edit.insert + text.slice(edit.to)
}

function select(offset: number) {
  if (!editor) return
  const at = new PositionMap(text).position(offset)
  editor.setSelections([{ anchor: at, head: at }])
  editor.focus()
}

function ready(ref: EditorRef) {
  editor = ref
  props.mode.connect({ applyEdit, text: () => text, select })
}

onUnmounted(() => {
  props.mode.connect(undefined)
  void props.mode.flush()
})
</script>

<template>
  <CodeEditor
    testID="source-editor"
    :initial="props.mode.initial.value"
    :accessibilityLabel="props.label"
    :decorations="decorations"
    :diagnostics="diagnostics"
    autoFocus
    @ready="ready"
    @change="changed"
    @blur="() => void props.mode.flush()"
  />
</template>
