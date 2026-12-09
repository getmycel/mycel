<script setup lang="ts">
// A value along a track, with its reading after it (Settings' preview dimming).
// Arrow keys step it; a drag follows the pointer. The label is its accessible
// name; `format` writes the reading ("Off", "30%").
import { Text, View } from "nsh"
import { Slider as BaseSlider } from "nsh/base"
import { computed } from "vue"
import { WASH } from "./motion"

const props = withDefaults(
  defineProps<{
    label: string
    modelValue: number
    min: number
    max: number
    step?: number
    /** What its value is called at the end of the track. */
    format?: (value: number) => string
    testID?: string
  }>(),
  { step: 1 },
)
const emit = defineEmits<{ "update:modelValue": [value: number] }>()

const reading = computed(() => (props.format ? props.format(props.modelValue) : String(props.modelValue)))
</script>

<template>
  <View class="gap-1.5">
    <Text class="text-sm font-medium text-foreground">{{ props.label }}</Text>
    <BaseSlider
      :testID="props.testID"
      :value="props.modelValue"
      :min="props.min"
      :max="props.max"
      :step="props.step"
      :accessibilityLabel="props.label"
      class="flex-row items-center gap-3"
      trackClass="h-1.5 flex-1 rounded-full bg-muted px-2 disabled:opacity-50"
      indicatorClass="h-full"
      rangeClass="-ml-2 rounded-full bg-primary"
      :thumbClass="`size-4 rounded-full border border-border bg-background shadow-sm ${WASH} hover:bg-card focus-visible:ring-2 focus-visible:ring-ring`"
      @change="(e) => emit('update:modelValue', e.value as number)"
    >
      <Text class="w-10 text-right text-sm text-muted-foreground">{{ reading }}</Text>
    </BaseSlider>
  </View>
</template>
