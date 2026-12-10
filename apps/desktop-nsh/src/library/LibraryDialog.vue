<script setup lang="ts">
// The workspace's Library: everything added once and available to every page,
// in one dialog with three tabs, Templates, Fonts and Plugins (arrows, Home and
// End move between the tabs). The tab chosen last is remembered while the app
// stays open. The panels exist only while it is open, so each opening starts
// with fresh statuses and drafts.
import { Scroll } from "nsh"
import { computed } from "vue"
import { hideDialog, isDialogOpen } from "../dialogs/dialogs"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import Tabs from "../ui/Tabs.vue"
import type { TabOption } from "../ui/types"
import FontsPanel from "./FontsPanel.vue"
import { libraryTab, setLibraryTab, type LibraryTab } from "./library"
import PluginsPanel from "./PluginsPanel.vue"
import TemplatesPanel from "./TemplatesPanel.vue"

const TABS: readonly TabOption[] = [
  { value: "templates", label: "Templates" },
  { value: "fonts", label: "Fonts" },
  { value: "plugins", label: "Plugins" },
]

const open = computed(() => isDialogOpen("library"))
const tab = computed<string>({
  get: () => libraryTab(),
  set: (next: string) => setLibraryTab(next as LibraryTab),
})
const onTemplates = computed(() => tab.value === "templates")
const onFonts = computed(() => tab.value === "fonts")
const onPlugins = computed(() => tab.value === "plugins")

</script>

<template>
  <Dialog testID="library" :open="open" title="Library" size="lg" tall @update:open="(o) => !o && hideDialog('library')">
    <Tabs testID="library-tabs" v-model="tab" :options="TABS" accessibilityLabel="Library" />
    <Scroll class="mt-3 flex-1">
      <TemplatesPanel v-if="onTemplates" />
      <FontsPanel v-else-if="onFonts" />
      <PluginsPanel v-else-if="onPlugins" />
    </Scroll>
    <template #footer>
      <Button testID="library-close" label="Close" variant="outline" @press="() => hideDialog('library')" />
    </template>
  </Dialog>
</template>
