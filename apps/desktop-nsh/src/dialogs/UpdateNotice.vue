<script setup lang="ts">
// The bar under the header once a newer version is found: "Mycel x is
// available." with Update and restart, and Later to set it aside (main's
// `UpdateNotice.vue`). While it downloads or installs the bar says so.
import { Text, View } from "nsh"
import { computed } from "vue"
import Button from "../ui/Button.vue"
import { foundUpdate, installFoundUpdate, later, noticeShown, updatePhase } from "./updates"

const shown = computed(() => noticeShown())
const phase = computed(() => updatePhase())
const version = computed(() => foundUpdate()?.version ?? "")
const text = computed(() => {
  if (phase.value === "downloading") return `Downloading Mycel ${version.value}…`
  if (phase.value === "installing") return `Installing Mycel ${version.value}…`
  return `Mycel ${version.value} is available.`
})
const idle = computed(() => phase.value === "available")
const installable = computed(() => foundUpdate()?.canInstall ?? true)
</script>

<template>
  <View v-if="shown" testID="update-notice" class="h-10 flex-row items-center gap-3 border-b border-border bg-muted px-4">
    <Text class="flex-1 text-sm text-foreground">{{ text }}</Text>
    <Button v-if="idle" testID="update-notice-later" label="Later" variant="ghost" size="sm" @press="later" />
    <Button v-if="idle" testID="update-notice-install" :label="installable ? 'Update and restart' : 'Download'" variant="primary" size="sm" @press="() => void installFoundUpdate()" />
  </View>
</template>
