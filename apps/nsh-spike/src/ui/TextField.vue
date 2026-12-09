<script setup lang="ts">
// A labelled text field: the label above it (also its accessible name), the
// input, and its help or error line under it. Check the value on submit, not
// on every key; an error names the fix.
import { Text, View, type ViewRef } from "nsh"
import { Input } from "nsh/base"
import { computed, ref } from "vue"
import { WASH } from "./motion"

const props = withDefaults(
  defineProps<{
    label: string
    modelValue: string
    /** Shown once the app has checked the value. */
    error?: string | null
    help?: string
    /** An example value; never the only label. */
    placeholder?: string
    multiline?: boolean
    masked?: boolean
    disabled?: boolean
    returnKeyType?: "next" | "done"
    testID?: string
  }>(),
  { error: null },
)
const emit = defineEmits<{ "update:modelValue": [value: string]; submit: [] }>()

const line = ref<ViewRef>()
const message = computed(() => props.error ?? props.help ?? "")
const field = computed(
  () =>
    `rounded-(--radius) border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground ${WASH} ` +
    (props.multiline ? "min-h-24 py-2 " : "h-8 ") +
    (props.error ? "border-destructive" : "border-input focus:border-ring") +
    (props.disabled ? " opacity-50" : ""),
)
</script>

<template>
  <View class="gap-1.5">
    <Text class="text-sm font-medium text-foreground">{{ props.label }}</Text>
    <Input
      :testID="props.testID"
      :value="props.modelValue"
      @change="(e) => emit('update:modelValue', e.value)"
      :class="field"
      :placeholder="props.placeholder"
      :multiline="props.multiline"
      :masked="props.masked"
      :readonly="props.disabled"
      :returnKeyType="props.returnKeyType"
      :accessibilityLabel="props.label"
      :accessibilityState="{ invalid: !!props.error, disabled: !!props.disabled }"
      :accessibilityDescribedBy="message ? line ?? null : null"
      @submit="emit('submit')"
    />
    <Text v-if="message" ref="line" :class="`text-xs ${props.error ? 'text-destructive' : 'text-muted-foreground'}`">{{ message }}</Text>
  </View>
</template>
