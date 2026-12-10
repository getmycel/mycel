<script setup lang="ts">
// The editor zoom's controls in the editor strip (main's `ZoomBar` with
// `label="Editor zoom"` in `PageView.vue`): out, the level (pressing it puts
// 100% back), in. The zoom is the window's (`zoom.ts`), so every editor
// follows it; shown while the pane shows its blocks, not the Typst source.
// Main shows it at every width. Here, while two panes show, the strip also
// holds the pane's title and Close (`PaneBar`), so beside a narrow editor side
// it gives the title the room (the keys and Ctrl+wheel still zoom).
import { View } from "nsh"
import { computed } from "vue"
import { zoomLabel } from "../preview/zoom"
import type { PaneContext } from "../shell/layout"
import { editorSideWidth } from "../shell/sizes"
import { sourceModeOf } from "../source/sourceMode"
import Button from "../ui/Button.vue"
import IconButton from "../ui/IconButton.vue"
import { EDITOR_ZOOM_MAX, EDITOR_ZOOM_MIN, editorZoom, zoomEditor } from "./zoom"

const props = defineProps<{ pane: PaneContext }>()

// A pane's key never changes for its life, so neither does its source mode.
const source = sourceModeOf(props.pane.key)
const zoom = computed(() => editorZoom.get())
const label = computed(() => zoomLabel(zoom.value))
/** The editor side's least width that has room for the zoom beside a pane's title, Close and the switch. */
const ROOM = 520
const roomy = computed(() => !props.pane.split || (editorSideWidth(props.pane.key) ?? ROOM) >= ROOM)
</script>

<template>
  <!-- In a View: a root `v-if` would be evaluated by the strip's slot (see the trail learning). -->
  <View class="flex-row">
    <View v-if="!source.open.value && roomy" :testID="`editor-zoom:${props.pane.key}`" role="toolbar" accessibilityLabel="Editor zoom" class="flex-row items-center gap-0.5">
      <IconButton
        testID="editor-zoom-out"
        icon="minus"
        size="sm"
        label="Zoom the editor out"
        shortcut="mod+-"
        :disabled="zoom <= EDITOR_ZOOM_MIN"
        @press="() => zoomEditor('out')"
      />
      <Button
        testID="editor-zoom-level"
        :label="label"
        variant="ghost"
        size="sm"
        :tooltip="zoom === 1 ? 'Editor at 100%' : 'Editor back to 100%'"
        shortcut="mod+0"
        @press="() => zoomEditor('reset')"
      />
      <IconButton
        testID="editor-zoom-in"
        icon="plus"
        size="sm"
        label="Zoom the editor in"
        shortcut="mod+="
        :disabled="zoom >= EDITOR_ZOOM_MAX"
        @press="() => zoomEditor('in')"
      />
    </View>
  </View>
</template>
