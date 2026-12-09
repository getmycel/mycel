<script setup lang="ts">
// A pane's editor area with source mode: the block editor (its default slot),
// or, while source mode is open, the document's Typst source over it. The
// block editor stays mounted, hidden, while the source shows: source edits land
// in its document, and it keeps its undo history.
//
// The block editor tells the source mode which document it shows: Workspace
// passes each `Editor`'s session to `sourceModeOf(pane.key).attach`.
import { Text, View } from "nsh"
import { computed, onUnmounted, watch } from "vue"
import { previewIn } from "../preview/registry"
import type { PaneContext } from "../shell/layout"
import Button from "../ui/Button.vue"
import { useSourceCommand } from "./command"
import SourceEditor from "./SourceEditor.vue"
import { sourceModeOf } from "./sourceMode"

const props = defineProps<{
  pane: PaneContext
  /** Whether the shown document takes edits (a page is read-only until checked). */
  editable: boolean
  /** The shown document's name, for the source editor's accessible name. */
  name: string
}>()

const mode = sourceModeOf(props.pane.key)
useSourceCommand()

watch(
  () => props.editable,
  (editable) => (mode.editable.value = editable),
  { immediate: true },
)
// Read-only while open (a page that turned out not to round-trip): back to blocks.
watch(
  () => props.editable,
  (editable) => {
    if (!editable && mode.open.value) void mode.setOpen(false)
  },
)

// What the pane's preview last compiled: its errors in the page are underlined
// in the source (again when source mode opens over a compile that had some).
watch(
  () => {
    const compile = previewIn(props.pane.key)?.session.compile
    return compile && mode.open.value ? ([compile.compiled.value, compile.issues.value] as const) : null
  },
  (latest) => {
    if (latest) mode.showCompiled(latest[0], latest[1])
  },
  { immediate: true },
)

const open = computed(() => mode.open.value)
const notice = computed(() => mode.notice.value)
const label = computed(() => `Typst source of ${props.name}`)

onUnmounted(() => void mode.close())
</script>

<template>
  <View class="flex-1">
    <View
      v-if="notice"
      testID="source-notice"
      class="flex-row items-center gap-3 border-b border-border bg-muted px-4 py-2"
    >
      <Text class="flex-1 text-sm text-muted-foreground">{{ notice }}</Text>
      <Button label="Dismiss" variant="ghost" size="sm" @press="() => mode.dismissNotice()" />
    </View>
    <!-- A new editor per opening, so its undo starts at the text it opened with. -->
    <View v-if="open" class="flex-1">
      <SourceEditor v-for="generation in [mode.generation.value]" :key="generation" :mode="mode" :label="label" />
    </View>
    <View :class="open ? 'hidden' : 'flex-1'">
      <slot />
    </View>
  </View>
</template>
