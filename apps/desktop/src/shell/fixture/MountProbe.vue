<script setup lang="ts">
// Says how many times it has been made (`probe.ts`): "editor-a made 1".
import { Text } from "nsh"
import { mounted } from "./probe"

const props = defineProps<{ name: string }>()
const count = mounted(props.name)
</script>

<template>
  <Text :testID="`probe:${props.name}`" class="p-4 text-sm text-foreground">{{ props.name }} made {{ count }}</Text>
</template>
