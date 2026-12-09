<script setup lang="ts">
// The editor strip's `Blocks | Typst` switch (the web app's `SourceSwitch.vue`):
// the pane's document as blocks, or as its Typst source. Ctrl/⌘+Alt+S does the
// same for the focused pane (`useSourceCommand`). Dimmed while the pane shows
// nothing it could edit as source (no document, or one that is read-only).
import { computed } from "vue"
import { shortcutOf } from "../shell/commands"
import type { PaneContext } from "../shell/layout"
import Segmented from "../ui/Segmented.vue"
import type { SegmentedOption } from "../ui/types"
import { sourceModeOf } from "./sourceMode"

const props = defineProps<{ pane: PaneContext }>()

// A pane's key never changes for its life, so neither does its source mode.
const mode = sourceModeOf(props.pane.key)

const options: readonly SegmentedOption[] = [
  { value: "blocks", label: "Blocks", tooltip: "Edit as blocks", shortcut: shortcutOf("toggle-source") },
  { value: "typst", label: "Typst", tooltip: "Edit the Typst source", shortcut: shortcutOf("toggle-source") },
]

const value = computed(() => (mode.open.value ? "typst" : "blocks"))
const disabled = computed(() => !mode.open.value && !mode.available.value)
</script>

<template>
  <Segmented
    :testID="`source-switch:${props.pane.key}`"
    :options="options"
    :modelValue="value"
    accessibilityLabel="Edit as"
    size="sm"
    :disabled="disabled"
    @update:modelValue="(v) => void mode.setOpen(v === 'typst')"
  />
</template>
