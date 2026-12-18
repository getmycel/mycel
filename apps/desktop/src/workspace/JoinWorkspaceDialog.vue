<script setup lang="ts">
// "Join a synced workspace…" in the switcher: a new workspace on this device
// that syncs one another device already syncs, filled from the server. The
// open workspace stays as it is (turning sync on for it is in its settings).
// The server's admin lets this device in with `add-member`, so the command,
// with this device's key, is shown to copy.
import { Clipboard, Text } from "nsh"
import { computed, ref, watch } from "vue"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import TextField from "../ui/TextField.vue"
import { syncStatus } from "../native/sync"
import type { WorkspaceStore } from "./store"

const props = defineProps<{ store: WorkspaceStore }>()

const server = ref("")
const workspace = ref("")
const name = ref("")
const device = ref("")
const error = ref<string | null>(null)
const busy = ref(false)
const copied = ref(false)

const shown = computed(() => props.store.dialog.value?.kind === "join-workspace")
const valid = computed(() => server.value.trim() !== "" && workspace.value.trim() !== "" && name.value.trim() !== "")
/** What the server's admin runs to let this device in. */
const command = computed(() => `mycel-server add-member ${workspace.value.trim() || "<workspace id>"} ${device.value || "<device key>"}`)

// Each time it opens it starts empty, with this device's key read again.
watch(
  shown,
  (open) => {
    if (!open) return
    server.value = ""
    workspace.value = ""
    name.value = ""
    error.value = null
    copied.value = false
    syncStatus().then(
      (status) => (device.value = status.device),
      () => (device.value = ""),
    )
  },
  { immediate: true },
)

const close = () => {
  if (!busy.value) props.store.dialog.value = null
}

async function copy() {
  await Clipboard.writeText(command.value)
  copied.value = true
}

async function join() {
  if (!valid.value || busy.value) return
  busy.value = true
  error.value = null
  try {
    await props.store.joinWorkspace(server.value.trim(), workspace.value.trim(), name.value.trim())
    busy.value = false
    close()
  } catch (e) {
    busy.value = false
    error.value = String(e)
  }
}
</script>

<template>
  <Dialog
    testID="join-dialog"
    :open="shown"
    title="Join a synced workspace"
    description="Makes a new workspace on this device with the pages another device syncs. The workspace open now stays as it is."
    @update:open="(open) => !open && close()"
  >
    <TextField label="Server" testID="join-server" placeholder="https://sync.example.com" v-model="server" />
    <TextField label="Workspace id (in its settings on the other device)" testID="join-id" v-model="workspace" />
    <TextField label="Its name on this device" testID="join-name" v-model="name" returnKeyType="done" @submit="join" />
    <Text class="text-sm text-muted-foreground">The server's admin lets this device in with:</Text>
    <TextField label="Command for the server's admin" testID="join-command" :modelValue="command" disabled />
    <Button testID="join-copy" :label="copied ? 'Copied' : 'Copy command'" variant="outline" size="sm" @press="copy" />
    <Text v-if="error" testID="join-error" role="alert" class="text-sm text-destructive">{{ error }}</Text>
    <template #footer>
      <Button testID="join-cancel" label="Cancel" variant="outline" :disabled="busy" @press="close" />
      <Button testID="join-submit" label="Join" variant="primary" :disabled="!valid || busy" @press="join" />
    </template>
  </Dialog>
</template>
