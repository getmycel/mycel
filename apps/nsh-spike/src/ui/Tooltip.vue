<script setup lang="ts">
// A tooltip's bubble: what an unfamiliar control does, and its shortcut. Give
// it to an element's `tooltip` slot (`<template #tooltip><Tooltip text="…" /></template>`);
// `Button` and `IconButton` take `tooltip` and `shortcut` props instead.
import { Text, keymap } from "nsh"
import { Tooltip as BaseTooltip } from "nsh/base"
import { computed } from "vue"
import { TOOLTIP_MOTION } from "./motion"
import { TOOLTIP } from "./styles"

const props = defineProps<{ text: string; shortcut?: string }>()

/** The shortcut as the platform writes it (`⌘⌥B`, `Ctrl+Alt+B`). */
const keys = computed(() => (props.shortcut ? keymap.label(props.shortcut) : ""))
</script>

<template>
  <BaseTooltip
    :class="`${TOOLTIP} ${TOOLTIP_MOTION.base}`"
    :startingClass="TOOLTIP_MOTION.starting"
    :endingClass="TOOLTIP_MOTION.ending"
    :disabled="!props.text"
  >
    <Text class="text-xs text-background">{{ props.text }}</Text>
    <Text v-if="keys" class="text-xs text-background/70">{{ keys }}</Text>
  </BaseTooltip>
</template>
