<script setup lang="ts">
// Every `ui` control in its variants and states, on one page: where a test
// presses each one, and where the light and dark screenshots of the design
// review come from. Its theme row changes the app's theme (`chooseTheme`).
import { Scroll, Text, View } from "nsh"
import { computed, ref } from "vue"
import { chooseTheme, themeChoice } from "../../shell/theme"
import ActionMenu from "../ActionMenu.vue"
import Button from "../Button.vue"
import Chip from "../Chip.vue"
import ContextMenu from "../ContextMenu.vue"
import Dialog from "../Dialog.vue"
import EmptyState from "../EmptyState.vue"
import IconButton from "../IconButton.vue"
import Segmented from "../Segmented.vue"
import Strip from "../Strip.vue"
import Switch from "../Switch.vue"
import TextField from "../TextField.vue"
import type { MenuEntry, SegmentedOption } from "../types"

const THEME_OPTIONS: readonly SegmentedOption[] = [
  { value: "system", label: "System" },
  { value: "mycel-light", label: "Light" },
  { value: "mycel-dark", label: "Dark" },
  { value: "catppuccin-mocha", label: "Mocha" },
]
const theme = computed<string>({
  get: () => themeChoice.value.mode,
  set: (mode: string) => void chooseTheme({ mode }),
})

const VIEW_OPTIONS: readonly SegmentedOption[] = [
  { value: "edit", label: "Editor", tooltip: "Editor only" },
  { value: "split", label: "Both", tooltip: "Editor and preview" },
  { value: "preview", label: "Preview", tooltip: "Preview only" },
]
const view = ref("split")

const ACTIONS: readonly MenuEntry[] = [
  { id: "rename", label: "Rename" },
  { id: "star", label: "Star", checked: true },
  { id: "export", label: "Export", submenu: [{ id: "export-pdf", label: "PDF" }, { id: "export-html", label: "HTML" }] },
  { separator: true },
  { id: "delete", label: "Delete page…", danger: true },
]

const chosen = ref("nothing")
const follow = ref(false)
const name = ref("")
const nameError = ref<string | null>(null)
const dialogOpen = ref(false)
const pressed = ref(0)

function submitName() {
  nameError.value = name.value.trim() ? null : "Give the page a name."
}
</script>

<template>
  <Scroll testID="gallery" class="flex-1 bg-background">
    <View class="gap-6 p-6">
      <View class="flex-row items-center gap-3">
        <Text role="header" class="flex-1 text-lg font-semibold text-foreground">Controls</Text>
        <Segmented testID="theme" v-model="theme" :options="THEME_OPTIONS" accessibilityLabel="Theme" size="sm" />
      </View>

      <View class="gap-2">
        <Text class="text-xs font-semibold text-muted-foreground">Buttons</Text>
        <View class="flex-row flex-wrap items-center gap-2">
          <Button testID="primary" label="Create page" variant="primary" @press="() => pressed++" />
          <Button label="Secondary" />
          <Button label="Outline" variant="outline" icon="open" />
          <Button label="Ghost" variant="ghost" />
          <Button label="Delete" variant="danger" />
          <Button label="Disabled" disabled />
          <Button label="Small" size="sm" shortcut="mod+s" />
          <IconButton icon="sidebar" label="Show or hide the sidebar" shortcut="mod+alt+b" />
          <IconButton icon="split" label="Two pages side by side" selected />
          <IconButton icon="settings" label="Settings" size="sm" />
          <Text testID="pressed" class="text-sm text-muted-foreground">Pressed {{ pressed }}</Text>
        </View>
      </View>

      <View class="gap-2">
        <Text class="text-xs font-semibold text-muted-foreground">Chips and switches</Text>
        <View class="flex-row flex-wrap items-center gap-2">
          <Chip label="Neutral" />
          <Chip label="Compiled" tone="accent" icon="check" />
          <Chip label="Read-only" tone="warn" icon="warning" />
          <Chip label="2 errors" tone="danger" />
          <Switch testID="follow" v-model="follow" label="Follow the caret" />
          <Text testID="follow-state" class="text-sm text-muted-foreground">{{ follow ? "Following" : "Not following" }}</Text>
        </View>
      </View>

      <View class="gap-2">
        <Text class="text-xs font-semibold text-muted-foreground">Segmented, menus</Text>
        <View class="flex-row flex-wrap items-center gap-3">
          <Segmented testID="view" v-model="view" :options="VIEW_OPTIONS" accessibilityLabel="View" />
          <Text testID="view-state" class="text-sm text-muted-foreground">View {{ view }}</Text>
          <ActionMenu testID="actions" :items="ACTIONS" label="Page actions" @select="(id) => (chosen = id)" />
          <ContextMenu :items="ACTIONS" @select="(id) => (chosen = id)">
            <View testID="context-target" class="rounded-(--radius) border border-dashed border-border px-3 py-2">
              <Text class="text-sm text-muted-foreground">Right-click here</Text>
            </View>
          </ContextMenu>
          <Text testID="chosen" class="text-sm text-muted-foreground">Chose {{ chosen }}</Text>
        </View>
      </View>

      <View class="gap-2">
        <Text class="text-xs font-semibold text-muted-foreground">Fields and dialogs</Text>
        <View class="w-80 gap-3">
          <TextField testID="name" v-model="name" label="Page name" placeholder="Meeting notes" :error="nameError" help="Shown in the sidebar." @submit="submitName" />
          <Button testID="open-dialog" label="Rename…" variant="outline" @press="() => (dialogOpen = true)" />
        </View>
        <Dialog testID="dialog" v-model:open="dialogOpen" title="Rename the page" description="The file keeps its name until you save.">
          <TextField v-model="name" label="Page name" />
          <template #footer>
            <Button label="Cancel" variant="ghost" @press="() => (dialogOpen = false)" />
            <Button testID="dialog-rename" label="Rename" variant="primary" @press="() => (dialogOpen = false)" />
          </template>
        </Dialog>
      </View>

      <View class="h-56 overflow-hidden rounded-(--radius-lg) border border-border">
        <Strip label="Editor">
          <Chip label="Read-only" tone="warn" icon="warning" />
          <template #end><IconButton icon="more" label="More" size="sm" /></template>
        </Strip>
        <EmptyState icon="split" title="No page in this pane" description="Pages open in the first pane for now.">
          <template #actions><Button label="Close the pane" variant="outline" size="sm" /></template>
        </EmptyState>
      </View>
    </View>
  </Scroll>
</template>
