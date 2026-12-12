<script setup lang="ts">
// Workspace settings' sync section: whether the open workspace syncs through
// a self-hosted `mycel-server`, turning it on or off, and joining a workspace
// another device syncs. The server's admin lets this device in by its key
// (`allow-device` to create, `add-member` to join), so the key is shown.
import { Text, View } from "nsh"
import { computed, onMounted, onUnmounted, ref, shallowRef } from "vue"
import Button from "../ui/Button.vue"
import TextField from "../ui/TextField.vue"
import { disableSync, enableSync, joinWorkspace, onSyncStatus, syncStatus, type SyncStatus } from "../native/sync"

const status = shallowRef<SyncStatus | null>(null)
const server = ref("")
const joining = ref("")
const joinName = ref("")
const error = ref<string | null>(null)
const busy = ref(false)

const STATES: Record<string, string> = {
  connecting: "Connecting…",
  connected: "Syncing",
  offline: "Offline, retrying",
  refused: "Refused by the server",
}
const stateText = computed(() => (status.value ? (STATES[status.value.state] ?? status.value.state) : ""))

async function refresh() {
  try {
    status.value = await syncStatus()
  } catch (e) {
    error.value = String(e)
  }
}

async function run(action: () => Promise<unknown>) {
  busy.value = true
  error.value = null
  try {
    await action()
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
    await refresh()
  }
}

const enable = () => run(() => enableSync(server.value.trim()))
const disable = () => run(() => disableSync())
const join = () => run(() => joinWorkspace(server.value.trim(), joining.value.trim(), joinName.value.trim()))

let stop: (() => void) | undefined
onMounted(() => {
  void refresh()
  stop = onSyncStatus(() => void refresh())
})
onUnmounted(() => stop?.())
</script>

<template>
  <View testID="sync-section" class="gap-2 pt-2">
    <Text role="header" class="text-sm font-semibold">Sync</Text>
    <template v-if="status?.enabled">
      <Text testID="sync-state" class="text-sm">{{ stateText }} with {{ status?.server }}</Text>
      <Text v-if="status?.error" class="text-xs text-muted-foreground">{{ status?.error }}</Text>
      <TextField label="Workspace id (for joining from another device)" testID="sync-workspace-id" :modelValue="status?.workspace ?? ''" disabled />
      <Button testID="sync-disable" label="Stop syncing" variant="outline" :disabled="busy" @press="disable" />
    </template>
    <template v-else>
      <Text class="text-sm text-muted-foreground">Sync this workspace through a Mycel server you run.</Text>
      <TextField label="Server" testID="sync-server" placeholder="https://sync.example.com" v-model="server" />
      <Button testID="sync-enable" label="Sync this workspace" variant="primary" :disabled="busy || !server.trim()" @press="enable" />
      <TextField label="Or join a workspace by its id" testID="sync-join-id" v-model="joining" />
      <TextField label="Its name on this device" testID="sync-join-name" v-model="joinName" />
      <Button testID="sync-join" label="Join as a new workspace" variant="outline" :disabled="busy || !server.trim() || !joining.trim()" @press="join" />
    </template>
    <TextField label="This device's key (for the server's admin)" testID="sync-device" :modelValue="status?.device ?? ''" disabled />
    <Text v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</Text>
  </View>
</template>
