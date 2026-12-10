<script setup lang="ts">
// The command palette (Ctrl+P or View's Find a Command or Page…): a search over
// the app's commands and, once something is typed, the workspace's pages. A
// chosen command runs through the registry; a chosen page opens in the focused
// pane. Escape clears the query and then closes it.
import { computed, ref, watch } from "vue"
import { run } from "../shell/commands"
import CommandMenu from "../ui/CommandMenu.vue"
import Dialog from "../ui/Dialog.vue"
import { hideDialog, isDialogOpen } from "./dialogs"
import { currentItems, openPaletteTarget, parseTarget } from "./palette"

const open = computed(() => isDialogOpen("palette"))
const query = ref("")
const items = computed(() => currentItems(query.value))

// Each opening starts empty.
watch(open, (now) => {
  if (!now) query.value = ""
})

function choose(id: string) {
  const target = parseTarget(id)
  hideDialog("palette")
  if (!target) return
  // The palette is gone before the command runs, so a dialog it opens takes its place.
  if (target.kind === "page") openPaletteTarget(target.id)
  else run(target.id)
}
</script>

<template>
  <Dialog testID="palette" :open="open" title="Commands and pages" size="md" bare @update:open="(o) => !o && hideDialog('palette')">
    <CommandMenu
      testID="palette-list"
      :items="items"
      :query="query"
      placeholder="Find a command or page…"
      accessibilityLabel="Find a command or page"
      emptyText="Nothing matches."
      @update:query="(q) => (query = q)"
      @select="choose"
      @cancel="() => hideDialog('palette')"
    />
  </Dialog>
</template>
