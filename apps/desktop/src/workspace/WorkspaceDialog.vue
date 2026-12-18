<script setup lang="ts">
// A workspace's name: "New workspace…" asks for one; the sidebar's cog
// renames the workspace, and offers deleting it when it isn't the only one.
import { View } from "nsh"
import { computed, ref, watch } from "vue"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import TextField from "../ui/TextField.vue"
import SyncSection from "./SyncSection.vue"
import type { WorkspaceStore } from "./store"

const props = defineProps<{ store: WorkspaceStore }>()

const name = ref("")
const creating = computed(() => props.store.dialog.value?.kind === "new-workspace")
// Joining has a dialog of its own (`JoinWorkspaceDialog.vue`).
const shown = computed(() => props.store.dialog.value !== null && props.store.dialog.value.kind !== "join-workspace")
const canDelete = computed(() => !creating.value && props.store.workspaces.value.length > 1)
const valid = computed(() => name.value.trim() !== "")

// Each time it opens it starts from what is stored.
watch(
  () => props.store.dialog.value,
  (dialog) => {
    if (!dialog) return
    name.value = dialog.kind === "new-workspace" ? "" : (props.store.entry.value?.name ?? "")
  },
  { immediate: true },
)

const close = () => (props.store.dialog.value = null)

function submit() {
  if (!valid.value) return
  const store = props.store
  const trimmed = name.value.trim()
  const isNew = creating.value
  close()
  if (isNew) void store.createWorkspace(trimmed)
  else void store.saveSettings(trimmed, store.settings.value)
}

function remove() {
  close()
  void props.store.deleteWorkspace()
}
</script>

<template>
  <Dialog
    testID="workspace-dialog"
    :open="shown"
    :title="creating ? 'New workspace' : 'Workspace settings'"
    :description="creating ? 'A workspace has its own pages, templates and settings, kept on this device.' : undefined"
    @update:open="(open) => !open && close()"
  >
    <TextField label="Name" testID="workspace-name" v-model="name" returnKeyType="done" @submit="submit" />
    <SyncSection v-if="!creating" />
    <template #footer>
      <Button v-if="canDelete" testID="delete-workspace" label="Delete workspace…" variant="outline" @press="remove" />
      <View class="flex-1" />
      <Button testID="workspace-cancel" label="Cancel" variant="outline" @press="close" />
      <Button testID="workspace-save" :label="creating ? 'Create' : 'Save'" variant="primary" :disabled="!valid" @press="submit" />
    </template>
  </Dialog>
</template>
