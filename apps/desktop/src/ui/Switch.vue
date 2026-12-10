<script setup lang="ts">
// A setting that takes effect at once: on or off, its label after it. The
// thumb slides at `fast`; the track fills with the primary color when on.
import { Text } from "nsh"
import { Switch as BaseSwitch } from "nsh/base"
import { FOCUS } from "./styles"

const props = defineProps<{ label: string; modelValue: boolean; disabled?: boolean; testID?: string }>()
const emit = defineEmits<{ "update:modelValue": [checked: boolean] }>()
</script>

<template>
  <BaseSwitch
    :testID="props.testID"
    :checked="props.modelValue"
    @change="(e) => emit('update:modelValue', e.checked)"
    :disabled="props.disabled"
    :class="`flex-row items-center gap-2 rounded-(--radius-sm) disabled:opacity-50 ${FOCUS}`"
    trackClass="h-5 w-9 justify-center rounded-full border border-border bg-muted px-0.5 transition-colors duration-180 ease-out checked:border-primary checked:bg-primary motion-reduce:transition-none"
    thumbClass="size-4 rounded-full bg-muted-foreground shadow-sm transition-transform duration-180 ease-out checked:translate-x-4 checked:bg-primary-foreground motion-reduce:transition-none"
  >
    <Text class="text-sm text-foreground">{{ props.label }}</Text>
  </BaseSwitch>
</template>
