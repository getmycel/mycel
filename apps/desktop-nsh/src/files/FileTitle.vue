<script setup lang="ts">
// The open document's title in the header, with a dot while it has edits that
// aren't saved.
import { Text } from "nsh"
import type { Document } from "./document"

const props = defineProps<{ doc: Document }>()
const { title, dirty } = props.doc
</script>

<template>
  <Text testID="title" class="min-w-0 line-clamp-1 text-sm font-semibold text-foreground">{{ title }}{{ dirty ? " •" : "" }}</Text>
</template>
