<script setup lang="ts">
// The switcher at the top of the sidebar, in two groups so the two kinds of
// place don't blur: Workspaces (what Mycel keeps and saves as you type;
// switching leaves for the chosen one) and On this device (open files and
// local folders, saved with Ctrl+S, in the disk color; these only change what
// the sidebar lists).
import { computed } from "vue"
import ActionMenu from "../ui/ActionMenu.vue"
import { switcherMenu } from "./menus"
import type { WorkspaceStore } from "./store"
import { nameOf } from "./tree"

const props = defineProps<{ store: WorkspaceStore }>()

const space = computed(() => props.store.space.value)
const disk = computed(() => space.value !== "mycel")
const label = computed(() =>
  space.value === "files" ? "Open files" : props.store.folder.value !== null ? nameOf(props.store.folder.value) : (props.store.entry.value?.name ?? "Mycel"),
)
const items = computed(() =>
  switcherMenu({
    workspaces: props.store.workspaces.value,
    current: props.store.entry.value?.id ?? null,
    space: space.value,
    hasFiles: props.store.files.value.length > 0,
    folders: props.store.folders.value,
    folderName: nameOf,
  }),
)

function onSelect(id: string) {
  const store = props.store
  if (id === "add-folder") void store.addFolder()
  else if (id === "remove-folder" && store.folder.value !== null) void store.removeFolder(store.folder.value)
  else if (id === "new-workspace") store.dialog.value = { kind: "new-workspace" }
  else if (id === "join-workspace") store.dialog.value = { kind: "join-workspace" }
  else if (id.startsWith("workspace:")) void store.switchTo(id.slice("workspace:".length))
  else if (id.startsWith("space:")) store.show(id.slice("space:".length))
}
</script>

<template>
  <ActionMenu
    testID="space-switcher"
    label="Switch workspace or folder"
    :text="label"
    :icon="space === 'files' ? 'file' : disk ? 'folder' : 'workspace'"
    :iconTone="disk ? 'disk' : 'primary'"
    :items="items"
    @select="onSelect"
  />
</template>
