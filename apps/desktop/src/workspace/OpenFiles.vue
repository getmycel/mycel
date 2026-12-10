<script setup lang="ts">
// The files on disk that are open, apart from the workspace's pages (each is
// a page linked to its file): closing one never deletes the file, and its menu
// says so. A dot marks unsaved changes; the row's tooltip is the path. Rename
// edits the file's name in place (same folder and extension).
import { Text, View } from "nsh"
import { ref } from "vue"
import ActionMenu from "../ui/ActionMenu.vue"
import ContextMenu from "../ui/ContextMenu.vue"
import Icon from "../ui/Icon.vue"
import InlineInput from "../ui/InlineInput.vue"
import NavRow from "../ui/NavRow.vue"
import { fileMenu } from "./menus"
import type { WorkspaceStore } from "./store"
import { nameOf } from "./tree"

const props = defineProps<{ store: WorkspaceStore; selected: string | null; dirty: (id: string) => boolean }>()
const emit = defineEmits<{ open: [id: string, side: boolean] }>()

/** The open file being renamed, and its name as typed. */
const renaming = ref<string | null>(null)
const draft = ref("")

function act(id: string, action: string) {
  const store = props.store
  if (action === "rename") {
    draft.value = nameOf(store.get(id)?.file ?? "")
    renaming.value = id
  } else if (action === "show-in-folder") void store.showInFolder(id)
  else if (action === "copy-into-workspace") void store.copyIntoWorkspace(id)
  else if (action === "close-file") void store.closeFile(id)
}

function finishRename(id: string, commit: boolean) {
  // Enter commits, and the field's blur as it goes would commit again.
  if (renaming.value !== id) return
  renaming.value = null
  if (commit) void props.store.renameFile(id, draft.value)
}
</script>

<template>
  <View v-if="props.store.files.value.length" class="gap-px">
    <Text role="header" class="px-3 pb-0.5 pt-2 text-xs font-semibold uppercase text-disk">Open files</Text>
    <Text class="px-3 pb-1 text-xs text-muted-foreground">Each saves to its own file with Ctrl+S.</Text>
    <ContextMenu v-for="file in props.store.files.value" :key="file.id" :items="fileMenu" @select="(action) => act(file.id, action)">
      <View v-if="renaming === file.id" class="mx-1 h-7 flex-row items-center pl-2 pr-1">
        <InlineInput
          v-model="draft"
          :label="`Rename ${nameOf(file.file)}`"
          testID="rename-file"
          @commit="finishRename(file.id, true)"
          @cancel="finishRename(file.id, false)"
        />
      </View>
      <NavRow
        v-else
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
