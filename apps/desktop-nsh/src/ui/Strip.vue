<script setup lang="ts">
// The 32pt bar above a pane's side (the web app's editor and preview strips):
// controls for that side at the start, more at the end. Its hairline is its
// own; what sits under it draws none.
import { View } from "nsh"

const props = defineProps<{ label: string; testID?: string }>()
</script>

<template>
  <View
    :testID="props.testID"
    :accessibilityLabel="props.label"
    class="h-8 flex-row items-center gap-2 border-b border-border bg-card ps-2 pe-1"
  >
    <View class="min-w-0 flex-1 flex-row items-center gap-2">
      <slot />
    </View>
    <View class="flex-row items-center gap-1">
      <slot name="end" />
    </View>
  </View>
</template>
