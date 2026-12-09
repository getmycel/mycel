<script setup lang="ts">
// The sidebar's frame: its surface and a heading; what lists in it (the page
// tree) is the default slot. Its width and whether it shows are the shell's
// (`layout.ts`): the panel around it resizes and collapses it.
import { Text, View } from "nsh"

const props = defineProps<{ title: string }>()
</script>

<template>
  <View testID="sidebar" class="flex-1 bg-sidebar" role="navigation" :accessibilityLabel="props.title">
    <Text role="header" class="px-4 pb-1 pt-3 text-xs font-semibold text-muted-foreground">{{ props.title }}</Text>
    <View class="flex-1">
      <slot />
    </View>
  </View>
</template>
