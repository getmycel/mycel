<script setup lang="ts">
// "Offline" in the header while the platform knows there is no network
// (main's `useOnline.ts` badge), and going offline and back announced. Pages
// are saved on this device either way; Typst Universe and `request()` hosts
// can't be reached.
import { View, network } from "nsh"
import { computed, watch } from "vue"
import Chip from "../ui/Chip.vue"
import { announceText } from "./announcer"

const offline = computed(() => !network().online)
watch(offline, (now) => announceText(now ? "Offline. Edits are saved on this device." : "Back online."))
</script>

<template>
  <!-- In a View: a root v-if would be evaluated by the header's slot. -->
  <View class="flex-row">
    <Chip v-if="offline" testID="offline" label="Offline" />
  </View>
</template>
