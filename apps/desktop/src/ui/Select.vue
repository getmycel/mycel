<script setup lang="ts">
// One value chosen from a list: a labelled field whose popup lists the
// options (Settings' light and dark theme picks). The label above it is also
// its accessible name. Keyboard, typeahead and dismissal are `nsh/base`'s `Select`.
import { Text, View } from "nsh"
import { Select as BaseSelect } from "nsh/base"
import { computed } from "vue"
import Icon from "./Icon.vue"
import { POPUP_MOTION, WASH } from "./motion"
import { FOCUS, MENU_ITEM, POPUP } from "./styles"
import type { SelectOption } from "./types"

const props = defineProps<{ label: string; modelValue: string; options: readonly SelectOption[]; testID?: string }>()
const emit = defineEmits<{ "update:modelValue": [value: string] }>()

const items = computed(() => props.options.map((o) => ({ value: o.value, title: o.title, disabled: o.disabled })))
const title = computed(() => props.options.find((o) => o.value === props.modelValue)?.title ?? "")
const popup = `${POPUP} min-w-0 ${POPUP_MOTION.base}`
</script>

<template>
  <View class="gap-1.5">
    <Text class="text-sm font-medium text-foreground">{{ props.label }}</Text>
    <BaseSelect
      :items="items"
      :value="props.modelValue"
      :accessibilityLabel="props.label"
      :offset="4"
      :popupClass="popup"
      :popupStartingClass="POPUP_MOTION.starting"
      :popupEndingClass="POPUP_MOTION.ending"
      :itemClass="`${MENU_ITEM} text-sm text-popover-foreground selected:font-medium`"
      backdropClass="bg-transparent"
      @change="(e) => e.value !== null && emit('update:modelValue', e.value)"
    >
      <template #trigger>
        <View
          :testID="props.testID"
          :class="`h-8 flex-row items-center justify-between gap-2 rounded-(--radius) border border-input bg-card px-3 hover:bg-foreground/5 active:bg-foreground/10 ${WASH} ${FOCUS}`"
        >
          <Text class="text-sm text-foreground">{{ title }}</Text>
          <Icon name="chevron-down" size="sm" tone="muted-foreground" />
        </View>
      </template>
    </BaseSelect>
  </View>
</template>
