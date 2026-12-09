<script setup lang="ts">
// The preview strip's Follow toggle: while on, the preview scrolls with the
// editor (both sides showing). One value for the window, remembered.
import { previewFollow } from "../pane/prefs"
import Button from "../ui/Button.vue"
import type { PaneContext } from "../shell/layout"

const props = defineProps<{ pane: PaneContext }>()
</script>

<template>
  <Button
    v-if="props.pane.mode === 'split'"
    testID="follow-toggle"
    label="Follow"
    variant="ghost"
    size="sm"
    :selected="previewFollow.get()"
    :tooltip="previewFollow.get() ? 'The preview follows the editor’s scrolling; press to stop' : 'Make the preview follow the editor’s scrolling'"
    @press="() => previewFollow.set(!previewFollow.get())"
  />
</template>
