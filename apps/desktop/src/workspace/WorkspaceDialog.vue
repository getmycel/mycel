<script setup lang="ts">
// A workspace's name and settings: "New workspace…" asks for a name; the
// sidebar's cog edits the name and how the editor's text looks, and offers
// deleting the workspace when it isn't the only one.
import { Text, View } from "nsh"
import { computed, ref, watch } from "vue"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import Segmented from "../ui/Segmented.vue"
import TextField from "../ui/TextField.vue"
import type { SegmentedOption } from "../ui/types"
import type { WorkspaceStore } from "./store"

const props = defineProps<{ store: WorkspaceStore }>()

type Look = "template" | "mycel"
const LOOKS: { value: Look; label: string; detail: string }[] = [
  {
    value: "template",
    label: "Like the template",
    detail: "The editor's text uses the template's body font and heading styles, close to the PDF.",
  },
  {
    value: "mycel",
    label: "Mycel's own look",
    detail: "The editor always uses Mycel's font and headings. Rendered blocks still show the template.",
  },
]
const options: SegmentedOption[] = LOOKS.map((l) => ({ value: l.value, label: l.label }))

const name = ref("")
const look = ref<Look>("template")
const setLook = (value: string) => {
  look.value = value === "mycel" ? "mycel" : "template"
}
const creating = computed(() => props.store.dialog.value?.kind === "new-workspace")
const shown = computed(() => props.store.dialog.value !== null)
const canDelete = computed(() => !creating.value && props.store.workspaces.value.length > 1)
const detail = computed(() => LOOKS.find((l) => l.value === look.value)?.detail ?? "")
const valid = computed(() => name.value.trim() !== "")

// Each time it opens it starts from what is stored.
watch(
  () => props.store.dialog.value,
  (dialog) => {
    if (!dialog) return
    name.value = dialog.kind === "new-workspace" ? "" : (props.store.entry.value?.name ?? "")
    look.value = props.store.settings.value.editorLook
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
  else void store.saveSettings(trimmed, { editorLook: look.value })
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
    <View v-if="!creating" class="gap-1.5">
      <Text class="text-sm font-medium text-foreground">Editor text</Text>
      <Segmented :modelValue="look" @update:modelValue="setLook" :options="options" accessibilityLabel="Editor text" testID="editor-look" />
      <Text class="text-xs text-muted-foreground">{{ detail }}</Text>
    </View>
    <template #footer>
      <Button v-if="canDelete" testID="delete-workspace" label="Delete workspace…" variant="outline" @press="remove" />
      <View class="flex-1" />
      <Button testID="workspace-cancel" label="Cancel" variant="outline" @press="close" />
      <Button testID="workspace-save" :label="creating ? 'Create' : 'Save'" variant="primary" :disabled="!valid" @press="submit" />
    </template>
  </Dialog>
</template>
