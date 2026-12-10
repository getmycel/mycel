<script setup lang="ts">
// The sidebar's frame: its surface, named for screen readers (main's `aria-label`,
// no visible heading: the tree has its own, and a second "Pages" above it only
// repeated it); what lists in it (the page tree) is the default slot. Its width
// and whether it shows are the shell's (`layout.ts`): the panel around it
// resizes and collapses it.
import { View } from "nsh"

const props = defineProps<{ title: string }>()
</script>

<template>
  <View testID="sidebar" class="flex-1 bg-sidebar pt-2" role="navigation" :accessibilityLabel="props.title">
    <slot />
  </View>
</template>
