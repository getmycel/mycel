<script setup lang="ts">
// Code in NSH's `Editor`, with the app's look: a page of source (line
// numbers, the active line, wrapping long lines) or a field inside a
// document (no gutter, growing with its text up to `maxRows` lines, then
// scrolling). Its text is its own from `initial` on: it reports each change,
// and whoever made it edits it through the `EditorRef` it hands out on
// mounting (`ready`), since a parent gets no handle on a `.vue` child.
//
// The app's highlighting comes in as `decorations` (the built-in grammar is
// off), the compiler's problems as `diagnostics`.
import { Editor, type EditorDecoration, type EditorDiagnostic, type EditorRef } from "nsh/base"
import { computed, onMounted, ref } from "vue"

type Variant = "page" | "field"

const props = withDefaults(
  defineProps<{
    /** The text it starts with (read once). */
    initial: string
    /** What screen readers call it. */
    accessibilityLabel: string
    variant?: Variant
    decorations?: readonly EditorDecoration[]
    diagnostics?: readonly EditorDiagnostic[]
    /** A field's most lines before it scrolls. */
    maxRows?: number
    autoFocus?: boolean
    testID?: string
  }>(),
  { variant: "page", decorations: () => [], diagnostics: () => [], maxRows: 20, autoFocus: false },
)
const emit = defineEmits<{
  change: [value: string]
  ready: [editor: EditorRef]
  focus: []
  blur: []
}>()

const editor = ref<EditorRef>()
onMounted(() => {
  if (editor.value) emit("ready", editor.value)
})

const page = computed(() => props.variant === "page")
/** The editor's parts in the app's tokens (its defaults are already the theme's; these set the app's choices). */
const classes = computed(() =>
  page.value
    ? { gutter: "bg-background", lineNumber: "text-xs", activeLine: "bg-foreground/4", selection: "bg-primary/20" }
    : { content: "ps-0", activeLine: "bg-transparent", selection: "bg-primary/20" },
)
</script>

<template>
  <Editor
    ref="editor"
    :testID="props.testID"
    :defaultValue="props.initial"
    :accessibilityLabel="props.accessibilityLabel"
    :highlighting="false"
    :decorations="[...(props.decorations ?? [])]"
    :diagnostics="[...(props.diagnostics ?? [])]"
    :lineNumbers="page"
    :activeLine="page"
    :folding="page"
    :indentGuides="page"
    :softWrap="true"
    :tabSize="2"
    :hardTabs="false"
    :scrollBeyondLastLine="page"
    :minRows="page ? undefined : 1"
    :maxRows="page ? undefined : props.maxRows"
    :autoFocus="props.autoFocus"
    :classes="classes"
    :class="page ? 'flex-1 bg-background' : 'bg-transparent'"
    @change="(e) => emit('change', e.value)"
    @focus="() => emit('focus')"
    @blur="() => emit('blur')"
  />
</template>
