<script setup lang="ts">
// A segmented control: one of a few views of the same thing (Edit / Split /
// Preview, Blocks / Typst). One toolbar stop: arrows move, Space and Return
// choose. One selection slides to the chosen option.
import { Text, View } from "nsh"
import { Toggle, ToggleGroup } from "nsh/base"
import { computed, ref } from "vue"
import { SLIDE, WASH } from "./motion"
import { FOCUS, type Size } from "./styles"
import Tooltip from "./Tooltip.vue"
import type { SegmentedOption } from "./types"

const props = withDefaults(
  defineProps<{
    options: readonly SegmentedOption[]
    modelValue: string
    accessibilityLabel: string
    size?: Size
    testID?: string
    /** Shown dimmed and not pressable: the choice can't be made now. */
    disabled?: boolean
  }>(),
  { size: "md" },
)
const emit = defineEmits<{ "update:modelValue": [value: string] }>()

/** Where each option was laid out, by value: the selection slides between them. */
const frames = ref<Record<string, { x: number; width: number }>>({})

const chosen = computed(() => frames.value[props.modelValue])
const indicatorStyle = computed(() => {
  const frame = chosen.value
  return frame
    ? { width: frame.width, transform: `translateX(${frame.x}px)`, opacity: 1 }
    : { width: 0, opacity: 0 }
})

const group = computed(
  () =>
    (props.size === "sm"
      ? "relative flex-row rounded-(--radius-sm) border border-border p-px"
      : "relative flex-row rounded-(--radius) border border-border p-0.5") + (props.disabled ? " opacity-50" : ""),
)
const option = computed(
  () =>
    `group justify-center ${WASH} ${FOCUS} hover:bg-foreground/5 ` +
    (props.size === "sm" ? "h-5 rounded-xs px-2" : "h-7 rounded-(--radius-sm) px-3"),
)
const indicator = computed(
  () =>
    `absolute start-0 bg-foreground/10 ${SLIDE} ` +
    (props.size === "sm" ? "top-px bottom-px rounded-xs" : "top-0.5 bottom-0.5 rounded-(--radius-sm)"),
)
const labelClass = computed(
  () =>
    `${props.size === "sm" ? "text-xs" : "text-sm"} text-muted-foreground group-aria-pressed:font-medium group-aria-pressed:text-foreground`,
)

function measure(value: string, bounds: { origin: { x: number }; size: { width: number } }) {
  const next = { x: bounds.origin.x, width: bounds.size.width }
  const old = frames.value[value]
  if (old && old.x === next.x && old.width === next.width) return
  frames.value = { ...frames.value, [value]: next }
}
</script>

<template>
  <ToggleGroup
    :testID="props.testID"
    axis="horizontal"
    :class="group"
    :accessibilityLabel="props.accessibilityLabel"
    :disabled="props.disabled"
  >
    <View :class="indicator" :style="indicatorStyle" accessibilityElementsHidden />
    <Toggle
      v-for="o in props.options"
      :key="o.value"
      :class="option"
      :pressed="props.modelValue === o.value"
      :disabled="props.disabled"
      :testID="`${props.testID ?? 'segment'}:${o.value}`"
      @change="emit('update:modelValue', o.value)"
      @layout="(e) => measure(o.value, e.bounds)"
    >
      <template #tooltip><Tooltip :text="o.tooltip ?? ''" :shortcut="o.shortcut" /></template>
      <Text :class="labelClass">{{ o.label }}</Text>
    </Toggle>
  </ToggleGroup>
</template>
