<script setup lang="ts">
// A square button showing one icon: a quiet toolbar command. `label` is its
// accessible name and its tooltip, with the shortcut beside it.
import { Button as BaseButton } from "nsh/base"
import { computed } from "vue"
import Icon from "./Icon.vue"
import type { IconName } from "./icons"
import { ICON_BUTTON_BASE, ICON_BUTTON_FRAME, MARKED, VARIANT_SURFACE, type Size } from "./styles"
import Tooltip from "./Tooltip.vue"

const props = withDefaults(
  defineProps<{
    icon: IconName
    label: string
    size?: Size
    /** Its keyboard shortcut (`"mod+alt+b"`), shown in the tooltip. */
    shortcut?: string
    disabled?: boolean
    /** A toggled button (the sidebar shown), or one whose menu is open. */
    selected?: boolean
    /** Whether what it opens is shown. */
    expanded?: boolean
    hasPopup?: boolean
    /** The keys act on it while the focus stays elsewhere (a bubble's buttons after Alt+F10): its ring shows. */
    marked?: boolean
    testID?: string
  }>(),
  { size: "md" },
)
const emit = defineEmits<{ press: [] }>()

const frame = computed(() => `${ICON_BUTTON_BASE} ${ICON_BUTTON_FRAME[props.size ?? "md"]} ${VARIANT_SURFACE.ghost}${props.marked ? ` ${MARKED}` : ""}`)
</script>

<template>
  <BaseButton
    :testID="props.testID"
    :class="frame"
    :disabled="props.disabled"
    :selected="props.selected"
    :expanded="props.expanded"
    :hasPopup="props.hasPopup"
    :accessibilityLabel="props.label"
    @press="emit('press')"
  >
    <template #tooltip><Tooltip :text="props.label" :shortcut="props.shortcut" /></template>
    <Icon :name="props.icon" :size="props.size" :tone="props.selected ? 'foreground' : 'muted-foreground'" />
  </BaseButton>
</template>
