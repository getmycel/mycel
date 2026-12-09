<script setup lang="ts">
// A labelled button: an application command. `variant` by meaning (primary
// for the decision area's default commit only), `size` by density. Its look,
// hover, press and focus come from here; callers give layout only.
import { Text } from "nsh"
import { Button as BaseButton } from "nsh/base"
import { computed } from "vue"
import Icon from "./Icon.vue"
import type { IconName } from "./icons"
import { BUTTON_BASE, BUTTON_FRAME, LABEL_SIZE, VARIANT_ICON, VARIANT_SURFACE, VARIANT_TEXT, type Size, type Variant } from "./styles"
import Tooltip from "./Tooltip.vue"

const props = withDefaults(
  defineProps<{
    label: string
    variant?: Variant
    size?: Size
    /** An icon before the label. */
    icon?: IconName
    disabled?: boolean
    /** A toggled button, or one whose menu is open. */
    selected?: boolean
    /** Its action runs: dimmed slightly, the same size. */
    busy?: boolean
    /** Whether what it opens is shown (a button that opens something). */
    expanded?: boolean
    /** What it does, when the label doesn't say it all. */
    tooltip?: string
    /** Its keyboard shortcut (`"mod+s"`), shown in the tooltip. */
    shortcut?: string
    testID?: string
  }>(),
  { variant: "secondary", size: "md" },
)
const emit = defineEmits<{ press: [] }>()

const frame = computed(
  () => `${BUTTON_BASE} ${BUTTON_FRAME[props.size ?? "md"]} ${VARIANT_SURFACE[props.variant ?? "secondary"]}${props.busy ? " opacity-80" : ""}`,
)
/** The icon shown (`v-if` narrowing doesn't reach the children). */
const icon = computed<IconName>(() => props.icon ?? "page")
const labelClass = computed(() => `${LABEL_SIZE[props.size ?? "md"]} font-medium ${VARIANT_TEXT[props.variant ?? "secondary"]}`)
/** A tooltip shows the shortcut even when the label is plain. */
const tip = computed(() => props.tooltip ?? (props.shortcut ? props.label : ""))
</script>

<template>
  <BaseButton
    :testID="props.testID"
    :class="frame"
    :disabled="props.disabled"
    :selected="props.selected"
    :busy="props.busy"
    :expanded="props.expanded"
    :accessibilityLabel="props.label"
    @press="emit('press')"
  >
    <template #tooltip><Tooltip :text="tip" :shortcut="props.shortcut" /></template>
    <Icon v-if="props.icon" :name="icon" :size="props.size" :tone="VARIANT_ICON[props.variant ?? 'secondary']" />
    <Text :class="labelClass">{{ props.label }}</Text>
  </BaseButton>
</template>
