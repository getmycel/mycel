<script setup lang="ts">
// Help > Check for Updates…: what the check found. The latest version, or an
// error, says so with one button; a newer version offers Update and restart or
// Later, and shows the download's progress and then the install.
import { Text } from "nsh"
import { computed } from "vue"
import { appVersion } from "../native/app"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import { hideDialog, isDialogOpen } from "./dialogs"
import { checkOutcome, downloadProgress, foundUpdate, installFoundUpdate, later, sizeLabel, updatePhase } from "./updates"

const open = computed(() => isDialogOpen("update"))
const phase = computed(() => updatePhase())
const found = computed(() => foundUpdate())
const outcome = computed(() => checkOutcome())
const progress = computed(() => downloadProgress())
const current = appVersion().version ?? ""

const title = computed(() => (found.value && phase.value !== null ? "Update available" : "Check for updates"))
const message = computed(() => {
  const update = found.value
  if (update && phase.value === "downloading") {
    const p = progress.value
    return p && p.total ? `Downloading Mycel ${update.version}: ${sizeLabel(p.received)} of ${sizeLabel(p.total)}.` : `Downloading Mycel ${update.version}…`
  }
  if (update && phase.value === "installing") return `Installing Mycel ${update.version}. Mycel restarts when it is done.`
  const result = outcome.value
  if (result?.kind === "failed" && update) return result.message
  if (update) return `Mycel ${update.version} is available.${update.notes ? ` ${update.notes}` : ""}`
  if (result?.kind === "checking") return "Looking for updates…"
  if (result?.kind === "latest") return `Mycel ${result.version || current} is the latest version.`
  if (result?.kind === "failed") return result.message.startsWith("Couldn't") ? result.message : `Couldn't check for updates: ${result.message}`
  return ""
})
const installable = computed(() => found.value?.canInstall ?? true)
const offering = computed(() => found.value !== null && phase.value === "available")
const busy = computed(() => phase.value === "downloading" || phase.value === "installing")
</script>

<template>
  <Dialog testID="update" :open="open" :title="title" @update:open="(o) => !o && hideDialog('update')">
    <Text testID="update-message" class="text-sm text-foreground">{{ message }}</Text>
    <template #footer>
      <Button v-if="offering" testID="update-later" label="Later" variant="outline" @press="later" />
      <Button v-if="offering" testID="update-install" :label="installable ? 'Update and restart' : 'Download'" variant="primary" @press="() => void installFoundUpdate()" />
      <Button v-if="!offering" testID="update-close" label="OK" :variant="busy ? 'outline' : 'primary'" :disabled="busy" @press="() => hideDialog('update')" />
    </template>
  </Dialog>
</template>
