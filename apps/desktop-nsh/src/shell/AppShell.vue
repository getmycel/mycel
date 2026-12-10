<script setup lang="ts">
// The window's frame, which the feature lanes fill: the header, notices under
// it, the sidebar, and one pane or two side by side. It owns the layout
// (`layout.ts`) and the commands that change it, starts the keyboard
// shortcuts and the application menu (`commands.ts`), and draws nothing of a
// document itself.
//
// Slots: `title`, `status` and `actions` in the header; `notices` under it;
// `sidebar` in the sidebar. Each pane's are props taking `{ pane }` (a
// `PaneContext`): `editorStrip`, `editorStripEnd`, `editor`, `rail`,
// `previewStrip`, `previewStripEnd`, `preview`; `blank(pane)` says a pane has
// nothing to show (it is then one area, its `editor` slot). Each runs once per pane:
// draw by `pane.key`, and read `pane.mode` and `pane.focused` in bindings.
import { View } from "nsh"
import { ResizablePanel, ResizablePanelGroup } from "nsh/base"
import { computed } from "vue"
import { isEnabled, run, startCommands, useCommand } from "./commands"
import {
  focusPane,
  layout,
  narrowWindow,
  paneShown,
  reportWindowWidth,
  setFirstPaneWidth,
  setSidebarWidth,
  setSplit,
  setViewMode,
  startLayout,
  toggleSidebar,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  type PaneContext,
} from "./layout"
import Segmented from "../ui/Segmented.vue"
import AppHeader from "./AppHeader.vue"
import Pane from "./Pane.vue"
import Sidebar from "./Sidebar.vue"

/** What a pane slot is given: one context for the pane's life. */
type PaneSlot = (scope: { pane: PaneContext }) => unknown

const props = defineProps<{
  /** The sidebar's heading, its accessible name too. */
  sidebarTitle?: string
  editorStrip?: PaneSlot
  editorStripEnd?: PaneSlot
  editor?: PaneSlot
  rail?: PaneSlot
  previewStrip?: PaneSlot
  previewStripEnd?: PaneSlot
  preview?: PaneSlot
  /** Whether a pane has nothing to show (no page in it): then it is one area, its `editor` slot alone. */
  blank?: (pane: PaneContext) => boolean
  /** The titles of the two panes, for the switch a narrow window shows (a pane without a page: empty). */
  paneTitles?: () => { a: string; b: string }
}>()

void startLayout()
startCommands()

useCommand("view-edit", () => setViewMode("edit"), undefined, () => layout.value.panes[layout.value.focused].mode === "edit")
useCommand("view-split", () => setViewMode("split"), undefined, () => layout.value.panes[layout.value.focused].mode === "split")
useCommand("view-preview", () => setViewMode("preview"), undefined, () => layout.value.panes[layout.value.focused].mode === "preview")
useCommand("toggle-sidebar", toggleSidebar, undefined, () => layout.value.sidebarOpen)
// With two panes the split command moves the focus to the other one (closing a pane is its own
// Close); with one it opens the second, showing the page there when there is one.
useCommand(
  "toggle-split",
  () => {
    if (layout.value.split) focusPane(layout.value.focused === "a" ? "b" : "a")
    else if (isEnabled("open-to-side")) run("open-to-side")
    else setSplit(true)
  },
  undefined,
  () => layout.value.split,
)
// Until the pages lane opens the page itself in the second pane: shows that pane.
useCommand("open-to-side", () => setSplit(true), () => !layout.value.split)

const sidebarOpen = computed(() => layout.value.sidebarOpen)
const sidebarWidth = computed(() => layout.value.sidebarWidth)
const split = computed(() => layout.value.split)
const firstWidth = computed(() => (layout.value.split ? layout.value.firstPaneWidth : null))
const switching = computed(() => split.value && narrowWindow.value)
/** A narrow window: the sidebar stacks above the workspace instead of beside it. */
const stacked = computed(() => narrowWindow.value)
const switchOptions = computed(() => {
  const titles = props.paneTitles?.()
  return [
    { value: "a", label: titles?.a || "First page" },
    { value: "b", label: titles?.b || "Second page" },
  ]
})
const focusedKey = computed<string>({
  get: () => layout.value.focused,
  set: (key) => focusPane(key === "b" ? "b" : "a"),
})
</script>

<template>
  <View testID="shell" class="flex-1 bg-background" @layout="(e) => reportWindowWidth(e.bounds.size.width)">
    <AppHeader>
      <template #title><slot name="title" /></template>
      <template #status><slot name="status" /></template>
      <template #actions><slot name="actions" /></template>
    </AppHeader>
    <slot name="notices" />
    <!-- A narrow window stacks the sidebar above the workspace (main's `DesktopLayout.vue`): two fifths of the height, its list scrolling. -->
    <View v-if="stacked && sidebarOpen" testID="sidebar-stacked" class="h-2/5 border-b border-border">
      <Sidebar :title="props.sidebarTitle ?? 'Pages'">
        <slot name="sidebar" />
      </Sidebar>
    </View>
    <!-- Two panes don't fit a narrow window: the focused one shows, and this switches to the other. -->
    <View v-if="switching" testID="pane-switch" class="h-10 flex-row items-center border-b border-border px-3">
      <Segmented v-model="focusedKey" :options="switchOptions" accessibilityLabel="Page shown" size="sm" />
    </View>
    <ResizablePanelGroup
      class="flex-1"
      handleClass="w-px bg-border transition-colors duration-120 ease-out group-hover:w-0.5 group-hover:bg-ring group-active:bg-ring motion-reduce:transition-none"
      handleAccessibilityLabel="Resize"
    >
      <ResizablePanel
        :visible="sidebarOpen && !stacked"
        fixed
        :size="sidebarWidth"
        :minSize="SIDEBAR_MIN"
        :maxSize="SIDEBAR_MAX"
        @resize="(e) => setSidebarWidth(e.size)"
      >
        <!-- Beside the workspace while the window is wide; the same slot moves above it when narrow. -->
        <Sidebar v-if="!stacked" :title="props.sidebarTitle ?? 'Pages'">
          <slot name="sidebar" />
        </Sidebar>
      </ResizablePanel>
      <ResizablePanel :visible="paneShown('a')" :size="firstWidth" :minSize="320" @resize="(e) => split && setFirstPaneWidth(e.size)">
        <Pane
          paneKey="a"
          :editorStrip="props.editorStrip"
          :editorStripEnd="props.editorStripEnd"
          :editor="props.editor"
          :rail="props.rail"
          :previewStrip="props.previewStrip"
          :previewStripEnd="props.previewStripEnd"
          :preview="props.preview"
          :blank="props.blank"
        />
      </ResizablePanel>
      <ResizablePanel :visible="paneShown('b')" :minSize="320">
        <!-- The second pane's content exists only while it shows. -->
        <Pane
          v-if="split"
          paneKey="b"
          :editorStrip="props.editorStrip"
          :editorStripEnd="props.editorStripEnd"
          :editor="props.editor"
          :rail="props.rail"
          :previewStrip="props.previewStrip"
          :previewStripEnd="props.previewStripEnd"
          :preview="props.preview"
          :blank="props.blank"
        />
      </ResizablePanel>
    </ResizablePanelGroup>
  </View>
</template>
