<script setup lang="ts">
// "A page wants to fetch data from <host>. Allow it?" (main's
// `BlockedHostPrompt.vue`): one bar for the first host a compile refused,
// with Allow (the library keeps it, every page may fetch from it) and a
// dismiss that asks again only for a host not yet answered.
import { Text, View } from "nsh"
import { computed, ref } from "vue"
import { notify } from "../dialogs/toasts"
import Button from "../ui/Button.vue"
import { allowSite, blockedHostsNow } from "./library"

/** Hosts the user said no to this session. */
const refused = ref<readonly string[]>([])
const host = computed(() => blockedHostsNow().find((h) => !refused.value.includes(h)) ?? "")
const shown = computed(() => host.value !== "")

async function allow() {
  const name = host.value
  try {
    await allowSite(name)
    notify(`Pages may fetch from ${name} now.`)
  } catch (error) {
    notify(`Couldn't allow ${name}: ${error instanceof Error ? error.message : String(error)}`, true)
  }
}
</script>

<template>
  <View v-if="shown" testID="blocked-host" role="alert" class="min-h-10 flex-row items-center gap-3 border-b border-border bg-muted px-4 py-1.5">
    <Text class="min-w-0 flex-1 text-sm text-foreground">{{ `A page wants to fetch data from ${host}. Allow it?` }}</Text>
    <Button testID="blocked-host-allow" label="Allow" variant="primary" size="sm" @press="() => void allow()" />
    <Button testID="blocked-host-dismiss" label="Not now" variant="ghost" size="sm" @press="() => (refused = [...refused, host])" />
  </View>
</template>
