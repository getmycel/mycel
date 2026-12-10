<script setup lang="ts">
// One option chosen from a few, each a row with its label, an explanation
// under it and, for a theme, its colours (`swatch`, data colours drawn as they
// are). Arrows move between them, Space or a press chooses. `columns` lays the
// rows out as a grid of cards (Settings' themes); otherwise one per line.
import { Text, View } from "nsh"
import { Radio, RadioGroup } from "nsh/base"
import { computed } from "vue"
import { WASH } from "./motion"
import Thumbnail from "./Thumbnail.vue"
import { FOCUS } from "./styles"
import type { RadioOption } from "./types"

/** A swatch as bars, the first one wide (the page colour), each keyed by place and colour. */
const bars = (colours: readonly string[]) =>
  colours.map((colour, i) => ({ key: `${i}:${colour}`, style: { flex: i === 0 ? 3 : 1, backgroundColor: colour } }))

const props = withDefaults(
  defineProps<{ options: readonly RadioOption[]; modelValue: string; accessibilityLabel: string; columns?: boolean; testID?: string }>(),
  { columns: false },
)
const emit = defineEmits<{ "update:modelValue": [value: string] }>()

const group = computed(() => (props.columns ? "flex-row flex-wrap gap-2" : "gap-1"))
const card = computed(
  () =>
    `group rounded-(--radius) border border-transparent p-2 hover:bg-foreground/5 checked:border-primary checked:bg-foreground/5 ${WASH} ${FOCUS} ` +
    (props.columns ? "w-[176px] gap-2" : "flex-row items-start gap-3"),
)
</script>

<template>
  <RadioGroup :testID="props.testID" :accessibilityLabel="props.accessibilityLabel" :class="group">
    <Radio
      v-for="o in props.options"
      :key="o.value"
      :testID="`${props.testID ?? 'radio'}:${o.value}`"
      :checked="props.modelValue === o.value"
      :accessibilityLabel="o.label"
      :class="card"
      @change="emit('update:modelValue', o.value)"
    >
      <Thumbnail v-if="o.thumbnail" :name="o.label" :src="o.thumbnail?.src" :width="120" />
      <View v-else-if="o.swatch" class="h-12 flex-row gap-1 overflow-hidden rounded-(--radius-sm) border border-border" accessibilityElementsHidden>
        <View v-for="bar in bars(o.swatch ?? [])" :key="bar.key" :style="bar.style" />
      </View>
      <View
        v-else
        class="mt-0.5 size-4 items-center justify-center rounded-full border-2 border-border group-checked:border-primary"
        accessibilityElementsHidden
      >
        <View class="size-2 rounded-full bg-primary opacity-0 group-checked:opacity-100" />
      </View>
      <View class="min-w-0 flex-1">
        <Text class="text-sm text-foreground group-checked:font-medium">{{ o.label }}</Text>
        <Text v-if="o.detail" class="text-xs text-muted-foreground">{{ o.detail }}</Text>
      </View>
    </Radio>
  </RadioGroup>
</template>
