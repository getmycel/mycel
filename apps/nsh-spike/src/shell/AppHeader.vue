<script setup lang="ts">
// The window's header (the web app's AppHeader): the sidebar's toggle, the
// application menu as a bar (Windows and Linux; macOS shows it in its own
// bar), the document's title and compile status, then the focused pane's
// view mode, the second pane's toggle, and the document's actions.
//
// Its controls run commands (`commands.ts`), so the header, the menu and the
// shortcuts do the same thing, and a lane that registers a command again
// changes all three.
import { View, platform } from "nsh"
import { computed } from "vue"
import ActionMenu from "../ui/ActionMenu.vue"
import AppMenuBar from "../ui/AppMenuBar.vue"
import IconButton from "../ui/IconButton.vue"
import Segmented from "../ui/Segmented.vue"
import type { SegmentedOption } from "../ui/types"
import { menuBarHidden } from "./menuBar"
import OfflineBadge from "./OfflineBadge.vue"
import { COMMANDS, isEnabled, isRegistered, pageMenuEntries, run, shortcutOf, type CommandId } from "./commands"
import { focusedMode, layout, type ViewMode } from "./layout"

/** macOS draws the application menu in its own bar; elsewhere it is hidden when the user chose so (Hide Menu Bar). */
const menuBar = computed(() => platform.os !== "macos" && !menuBarHidden())

// Main's view toolbar (`ViewToolbar.vue`, "View mode"), named Editor and Both rather than its Edit and
// Split: this header also draws the menu bar, whose Edit menu sits a few points away.
const VIEW_OPTIONS: readonly SegmentedOption[] = [
  { value: "edit", label: "Editor", tooltip: COMMANDS["view-edit"].label },
  { value: "split", label: "Both", tooltip: COMMANDS["view-split"].label },
  { value: "preview", label: "Preview", tooltip: COMMANDS["view-preview"].label },
]

const viewMode = computed<string>({
  get: () => focusedMode.value,
  set: (mode: string) => void run(`view-${mode as ViewMode}`),
})
const sidebarOpen = computed(() => layout.value.sidebarOpen)
const split = computed(() => layout.value.split)
const pageItems = computed(() => pageMenuEntries())
</script>

<template>
  <View class="h-11 flex-row items-center gap-1 border-b border-border bg-background px-2">
    <IconButton
      testID="toggle-sidebar"
      icon="sidebar"
      :label="COMMANDS['toggle-sidebar'].label"
      :shortcut="shortcutOf('toggle-sidebar')"
      :selected="sidebarOpen"
      @press="() => run('toggle-sidebar')"
    />
    <AppMenuBar v-if="menuBar" />
    <View class="min-w-0 flex-1 flex-row items-center gap-2 px-1">
      <View class="mr-1 h-4 w-px bg-border" accessibilityElementsHidden />
      <slot name="title" />
      <slot name="status" />
      <OfflineBadge />
    </View>
    <Segmented testID="view-mode" v-model="viewMode" :options="VIEW_OPTIONS" accessibilityLabel="View mode" size="sm" />
    <IconButton
      testID="toggle-split"
      icon="split"
      :label="COMMANDS['toggle-split'].label"
      :shortcut="shortcutOf('toggle-split')"
      :selected="split"
      @press="() => run('toggle-split')"
    />
    <IconButton
      v-if="isRegistered('open-to-side')"
      testID="open-to-side"
      icon="open"
      :label="COMMANDS['open-to-side'].label"
      :disabled="!isEnabled('open-to-side')"
      @press="() => run('open-to-side')"
    />
    <View class="flex-row items-center gap-1">
      <slot name="actions" />
      <ActionMenu v-if="pageItems.length" testID="page-actions" label="Page actions" :items="pageItems" @select="(id) => run(id as CommandId)" />
    </View>
  </View>
</template>
