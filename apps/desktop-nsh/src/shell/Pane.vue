<script setup lang="ts">
// One pane: the editor side (its strip, the editor, and a rail beside it) and
// the preview side (its strip and the preview), side by side with a handle
// between them. The pane's view mode hides a side; a hidden side stays
// mounted, so an editor keeps its undo history and a preview its scroll.
//
// What fills it is the lanes': each slot gets `{ pane }`, one `PaneContext`
// for the pane's life, whose getters (`pane.mode`, `pane.focused`) stay
// current in bindings.
import { View } from "nsh"
import { ResizablePanel, ResizablePanelGroup } from "nsh/base"
import { computed } from "vue"
import Strip from "../ui/Strip.vue"
import { focusPane, layout, paneContext, setEditorWidth, type PaneContext, type PaneKey } from "./layout"
import { reportEditorSide } from "./sizes"
import { railSide } from "../pane/prefs"

const props = defineProps<{
  paneKey: PaneKey
  /** Whether the pane has nothing to show: then it is one area, the `editor` slot alone. */
  blank?: (pane: PaneContext) => boolean
}>()

// The key never changes for a pane's life: the shell draws one Pane per key.
const pane = paneContext(props.paneKey)

const mode = computed(() => layout.value.panes[props.paneKey].mode)
const blank = computed(() => props.blank?.(pane) ?? false)
const showsEditor = computed(() => blank.value || mode.value !== "preview")
const showsPreview = computed(() => !blank.value && mode.value !== "edit")
/** The rail on the editor's left (Settings › Layout). */
const railLeft = computed(() => railSide.get() === "left")
void railSide.load()
/** The editor's stored width while both sides show; otherwise it fills the pane. */
const editorWidth = computed(() => (showsEditor.value && showsPreview.value ? layout.value.panes[props.paneKey].editorWidth : null))
/** Marks the pane commands act on, while there are two. */
const frame = computed(
  () =>
    "flex-1 border-t-2 bg-background transition-colors duration-120 ease-out motion-reduce:transition-none " +
    (layout.value.split && pane.focused ? "border-primary" : "border-transparent"),
)
</script>

<template>
  <View :testID="`pane:${props.paneKey}`" :class="frame" @touchStartCapture="() => focusPane(props.paneKey)">
    <ResizablePanelGroup
      class="flex-1"
      handleClass="w-px bg-border transition-colors duration-120 ease-out group-hover:w-0.5 group-hover:bg-ring group-active:bg-ring motion-reduce:transition-none"
      handleAccessibilityLabel="Resize the editor and the preview"
      @resize="(e) => e.sizes.length === 2 && setEditorWidth(props.paneKey, e.sizes[0] ?? 0)"
    >
      <ResizablePanel :visible="showsEditor" :size="editorWidth" :minSize="240">
        <View :testID="`pane:${props.paneKey}:editor`" class="flex-1" @layout="(e) => reportEditorSide(props.paneKey, e.bounds.size.width)">
          <Strip label="Editor">
            <slot name="editorStrip" :pane="pane" />
            <template #end><slot name="editorStripEnd" :pane="pane" /></template>
          </Strip>
          <!-- The rail (contents, files) is on the side Settings names: left by default; main has it on the right. -->
          <View class="flex-1 flex-row">
            <template v-if="railLeft"><slot name="rail" :pane="pane" /></template>
            <View class="flex-1">
              <slot name="editor" :pane="pane" />
            </View>
            <template v-if="!railLeft"><slot name="rail" :pane="pane" /></template>
          </View>
        </View>
      </ResizablePanel>
      <ResizablePanel :visible="showsPreview" :minSize="240">
        <View :testID="`pane:${props.paneKey}:preview`" class="flex-1 bg-muted">
          <Strip label="Preview">
            <slot name="previewStrip" :pane="pane" />
            <template #end><slot name="previewStripEnd" :pane="pane" /></template>
          </Strip>
          <View class="flex-1">
            <slot name="preview" :pane="pane" />
          </View>
        </View>
      </ResizablePanel>
    </ResizablePanelGroup>
  </View>
</template>
