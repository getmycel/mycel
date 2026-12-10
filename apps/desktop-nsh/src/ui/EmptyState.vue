<script setup lang="ts">
// What a region shows with nothing in it: what belongs here and how it gets
// here, with the action that does it (the `actions` slot) when there is one.
import { Text, View } from "nsh"
import { computed } from "vue"
import Icon from "./Icon.vue"
import type { IconName } from "./icons"

const props = defineProps<{ title: string; description?: string; icon?: IconName; testID?: string }>()

const icon = computed<IconName>(() => props.icon ?? "page")
</script>

<template>
  <View :testID="props.testID" class="flex-1 items-center justify-center gap-3 p-8">
    <Icon v-if="props.icon" :name="icon" tone="muted-foreground" />
    <View class="max-w-80 items-center gap-1">
      <Text role="header" class="text-center text-base font-semibold text-foreground">{{ props.title }}</Text>
      <Text v-if="props.description" class="text-center text-sm text-muted-foreground">{{ props.description }}</Text>
    </View>
    <View class="flex-row gap-2">
      <slot name="actions" />
    </View>
  </View>
</template>
