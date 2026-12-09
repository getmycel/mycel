<script setup lang="ts">
// A block atom's Typst source as a small code editor inside the document (the
// web app's `source/field.ts`): the engine's highlighting (an equation's
// inside as math), its own undo, Tab indents by two spaces, and it grows with
// its text up to about twenty lines, then scrolls. Escape gives the block
// editor the keyboard back, as does Ctrl/⌘+Enter, and Enter in a one-line
// field (a call); elsewhere Enter is a new line.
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
const emit = defineEmits<{ change: [value: string]; done: [] }>()

const text = ref(props.initial)
const decorations = useTypstHighlight(() => text.value, props.math)

let unbind: (() => void) | undefined

function changed(value: string) {
  text.value = value
  emit("change", value)
}

const done = () => emit("done")

/** While the field has the focus its keys come before the code editor's own (Escape, Enter). */
function focused() {
  unbind?.()
  const keys: Record<string, () => void> = { escape: done, "mod+enter": done }
  if (props.singleLine) keys.enter = done
  unbind = keymap.bind(keys, { overFocused: true })
}

function blurred() {
  unbind?.()
  unbind = undefined
}

onUnmounted(blurred)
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
