<script setup lang="ts">
// Workspace settings' sync section: whether the open workspace syncs through
// a self-hosted `mycel-server`, and turning it on or off. Joining a workspace
// another device syncs makes a new one, so it is in the switcher
// (`JoinWorkspaceDialog.vue`), not here. The server's admin lets this device
// in by its key (`allow-device` to sync a workspace of its own), so the
// command is shown to copy; once syncing, so is the id other devices join by.
import { Clipboard, Text, View } from "nsh"
import { computed, onMounted, onUnmounted, ref, shallowRef } from "vue"
import Button from "../ui/Button.vue"
import TextField from "../ui/TextField.vue"
import { disableSync, enableSync, onSyncStatus, syncStatus, type SyncStatus } from "../native/sync"

const status = shallowRef<SyncStatus | null>(null)
const server = ref("")
const error = ref<string | null>(null)
const busy = ref(false)
/** What was copied last: the id or the admin's command. */
const copied = ref<"id" | "command" | null>(null)

const STATES: Record<string, string> = {
  connecting: "Connecting…",
  connected: "Syncing",
  offline: "Offline, retrying",
  refused: "Refused by the server",
}
/** The status while this workspace syncs: one name, so the template's `v-if` narrows it. */
const synced = computed(() => (status.value?.enabled ? status.value : null))
const stateText = computed(() => (status.value ? (STATES[status.value.state] ?? status.value.state) : ""))
/** What the server's admin runs to let this device sync a workspace of its own. */
const command = computed(() => `mycel-server allow-device ${status.value?.device || "<device key>"}`)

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

async function copy(what: "id" | "command") {
  const text = what === "id" ? (status.value?.workspace ?? "") : command.value
  if (!text) return
  await Clipboard.writeText(text)
  copied.value = what
}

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
    <template v-if="synced">
      <Text testID="sync-state" class="text-sm">{{ stateText }} with {{ synced.server }}</Text>
      <Text v-if="synced.error" class="text-xs text-muted-foreground">{{ synced.error }}</Text>
      <TextField label="Id to join from another device" testID="sync-workspace-id" :modelValue="synced.workspace" disabled />
      <Text class="text-xs text-muted-foreground">On the other device: the switcher's "Join a synced workspace…".</Text>
      <Button testID="sync-copy-id" :label="copied === 'id' ? 'Copied' : 'Copy id'" variant="outline" size="sm" @press="() => copy('id')" />
      <Button testID="sync-disable" label="Stop syncing" variant="outline" :disabled="busy" @press="disable" />
    </template>
    <template v-else>
      <Text class="text-sm text-muted-foreground">Sync this workspace through a Mycel server you run: its pages go to the server, and other devices join it by its id.</Text>
      <TextField label="Server" testID="sync-server" placeholder="https://sync.example.com" v-model="server" />
      <Text class="text-sm text-muted-foreground">The server's admin lets this device in with:</Text>
      <TextField label="Command for the server's admin" testID="sync-command" :modelValue="command" disabled />
      <Button testID="sync-copy-command" :label="copied === 'command' ? 'Copied' : 'Copy command'" variant="outline" size="sm" @press="() => copy('command')" />
      <Button testID="sync-enable" label="Sync this workspace" variant="primary" :disabled="busy || !server.trim()" @press="enable" />
    </template>
    <Text v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</Text>
  </View>
</template>
