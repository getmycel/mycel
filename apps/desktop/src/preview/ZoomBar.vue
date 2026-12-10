<script setup lang="ts">
// A zoom's controls in a pane strip: out, the current level (pressing it
// resets to Fit), in. Shown once there is a page to zoom.
import { View } from "nsh"
import { computed } from "vue"
import type { PaneContext } from "../shell/layout"
import Button from "../ui/Button.vue"
import IconButton from "../ui/IconButton.vue"
import { previewFor } from "./registry"

const props = defineProps<{ pane: PaneContext }>()
const { session } = previewFor(props.pane.key)

const shown = computed(() => session.compile.pages.value.length > 0)
</script>

<template>
  <View v-if="shown" testID="zoom-bar" role="toolbar" accessibilityLabel="Preview zoom" class="flex-row items-center gap-0.5">
    <IconButton testID="zoom-out" icon="minus" size="sm" label="Zoom out" shortcut="mod+-" @press="() => session.zoomOut()" />
    <Button
      testID="zoom-level"
      :label="session.label.value"
      variant="ghost"
      size="sm"
      :tooltip="session.zoom.value === null ? 'Fitting the pane' : 'Fit to the pane'"
      shortcut="mod+0"
      @press="() => session.resetZoom()"
    />
    <IconButton testID="zoom-in" icon="plus" size="sm" label="Zoom in" shortcut="mod+=" @press="() => session.zoomIn()" />
  </View>
</template>
