<script setup lang="ts">
// The files on disk that are open, apart from the workspace's pages (each is
// a page linked to its file): closing one never deletes the file, and its menu
// says so. A dot marks unsaved changes; the row's tooltip is the path.
import { Text, View } from "nsh"
import ActionMenu from "../ui/ActionMenu.vue"
import ContextMenu from "../ui/ContextMenu.vue"
import Icon from "../ui/Icon.vue"
import NavRow from "../ui/NavRow.vue"
import { fileMenu } from "./menus"
import type { WorkspaceStore } from "./store"
import { nameOf } from "./tree"

const props = defineProps<{ store: WorkspaceStore; selected: string | null; dirty: (id: string) => boolean }>()
const emit = defineEmits<{ open: [id: string, side: boolean] }>()

function act(id: string, action: string) {
  const store = props.store
  if (action === "show-in-folder") void store.showInFolder(id)
  else if (action === "copy-into-workspace") void store.copyIntoWorkspace(id)
  else if (action === "close-file") void store.closeFile(id)
}
</script>

<template>
  <View v-if="props.store.files.value.length" class="gap-px">
    <Text role="header" class="px-3 pb-0.5 pt-2 text-xs font-semibold uppercase text-disk">Open files</Text>
    <Text class="px-3 pb-1 text-xs text-muted-foreground">Each saves to its own file with Ctrl+S.</Text>
    <ContextMenu v-for="file in props.store.files.value" :key="file.id" :items="fileMenu" @select="(action) => act(file.id, action)">
      <NavRow
        :testID="`file:${nameOf(file.file)}`"
        :label="nameOf(file.file)"
        icon="file"
        disk
        :current="file.id === props.selected"
        :tooltip="file.file ?? ''"
        @press="(side) => emit('open', file.id, side)"
      >
        <template #end>
          <View v-if="props.dirty(file.id)" testID="dirty-dot" accessibilityLabel="Unsaved changes" class="size-4 items-center justify-center">
            <Icon name="dot" size="sm" tone="primary" />
          </View>
          <ActionMenu
            :testID="`file-actions:${nameOf(file.file)}`"
            :label="`Actions for ${nameOf(file.file)}`"
            :items="fileMenu"
            size="sm"
            triggerClass="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            @select="(action) => act(file.id, action)"
          />
        </template>
      </NavRow>
    </ContextMenu>
  </View>
</template>
