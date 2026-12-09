<script setup lang="ts">
// The sections of one place as a row of tabs (the Library's Templates, Fonts
// and Plugins): one selection slides under the chosen tab; arrows, Home and
// End move between them. The panels are the caller's, below it: show the one
// `modelValue` names.
import { Text } from "nsh"
import { Tab, Tabs as BaseTabs } from "nsh/base"
import { FOCUS } from "./styles"
import { WASH } from "./motion"
import type { TabOption } from "./types"

const props = defineProps<{ options: readonly TabOption[]; modelValue: string; accessibilityLabel: string; testID?: string }>()
const emit = defineEmits<{ "update:modelValue": [value: string] }>()
</script>

<template>
  <BaseTabs
    :testID="props.testID"
    orientation="horizontal"
    class="relative flex-row gap-1 border-b border-border"
    indicatorClass="bottom-0 h-0.5 rounded-full bg-primary transition-all duration-240 ease-in-out motion-reduce:transition-none"
    :accessibilityLabel="props.accessibilityLabel"
  >
    <Tab
      v-for="o in props.options"
      :key="o.value"
      :testID="`${props.testID ?? 'tab'}:${o.value}`"
      :selected="props.modelValue === o.value"
      :class="`group h-8 justify-center rounded-t-(--radius-sm) px-3 ${WASH} ${FOCUS} hover:bg-foreground/5`"
      @press="emit('update:modelValue', o.value)"
    >
      <Text class="text-sm text-muted-foreground group-selected:font-medium group-selected:text-foreground">{{ o.label }}</Text>
    </Tab>
  </BaseTabs>
</template>
