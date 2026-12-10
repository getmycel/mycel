<script setup lang="ts">
// A block atom's Typst source as a small code editor inside the document (the
// web app's `source/field.ts`): the engine's highlighting (an equation's
// inside as math), its own undo, Tab indents by two spaces, and it grows with
// its text up to about twenty lines, then scrolls. Escape cancels; Ctrl/⌘+Enter
// finishes, as does Enter in a one-line field (a call); elsewhere Enter is a
// new line. Backspace or Delete in an empty field asks to remove its block.
import { keymap } from "nsh"
import { onUnmounted, ref } from "vue"
import CodeEditor from "../ui/CodeEditor.vue"
import { useTypstHighlight } from "./useTypstHighlight"

const props = withDefaults(
  defineProps<{
    /** The source it starts with (read once). */
    initial: string
    /** What screen readers call it. */
    label: string
    /** An equation's inside: highlighted as math. */
    math?: boolean
    /** A field of one line: Enter finishes it. */
    singleLine?: boolean
    testID?: string
  }>(),
  { math: false, singleLine: false },
)
const emit = defineEmits<{
  change: [value: string]
  /** Ctrl/⌘+Enter, or Enter in a one-line field. */
  finish: []
  /** Escape. */
  cancel: []
  /** Backspace (-1) or Delete (1) in the empty field. */
  remove: [direction: -1 | 1]
  /** The field lost the keyboard. */
  blur: []
}>()

const text = ref(props.initial)
const decorations = useTypstHighlight(() => text.value, props.math)

let unbind: (() => void) | undefined
let hasFocus = false

function changed(value: string) {
  const emptied = (value === "") !== (text.value === "")
  text.value = value
  emit("change", value)
  // Backspace and Delete are the field's own until it is empty.
  if (emptied && hasFocus) bindKeys()
}

/** While the field has the focus its keys come before the code editor's own (Escape, Enter; Backspace once empty). */
function bindKeys() {
  unbind?.()
  const keys: Record<string, () => void> = { escape: () => emit("cancel"), "mod+enter": () => emit("finish") }
  if (props.singleLine) keys.enter = () => emit("finish")
  if (text.value === "") {
    keys.backspace = () => emit("remove", -1)
    keys.delete = () => emit("remove", 1)
  }
  // `always`: Enter and Backspace are keys a text field types with.
  unbind = keymap.bind(keys, { overFocused: true, when: "always" })
}

function focused() {
  hasFocus = true
  bindKeys()
}

function blurred() {
  hasFocus = false
  unbind?.()
  unbind = undefined
  emit("blur")
}

onUnmounted(() => unbind?.())
</script>

<template>
  <CodeEditor
    :testID="props.testID"
    variant="field"
    :initial="props.initial"
    :accessibilityLabel="props.label"
    :decorations="decorations"
    :maxRows="props.singleLine ? 1 : 20"
    autoFocus
    @change="changed"
    @focus="focused"
    @blur="blurred"
  />
</template>
