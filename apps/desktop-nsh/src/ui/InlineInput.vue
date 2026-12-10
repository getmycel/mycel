<script setup lang="ts">
// A one-line field in place of a label: renaming a row where it sits. It takes
// the keyboard focus when it appears with its text selected; Enter commits,
// Escape cancels, and leaving it commits (as the desktop app's). The caller
// may hear `commit` twice (Enter, then the blur as the field goes): it ignores
// the second. Its accessible name is `label`.
import { keymap } from "nsh"
import { Input } from "nsh/base"
import { onUnmounted } from "vue"
import { WASH } from "./motion"

const props = defineProps<{ modelValue: string; label: string; testID?: string }>()
const emit = defineEmits<{ "update:modelValue": [value: string]; commit: []; cancel: [] }>()

// Escape is the app's key command while the field is on screen (a shortcut hears it before the field does).
const unbind = keymap.bind("escape", () => emit("cancel"))
onUnmounted(unbind)
</script>

<template>
  <Input
    :testID="props.testID"
    :value="props.modelValue"
    :class="`h-6 min-w-0 flex-1 rounded-(--radius-sm) border border-ring bg-card px-1.5 text-sm text-foreground ${WASH}`"
    :accessibilityLabel="props.label"
    returnKeyType="done"
    submitBehavior="submit"
    autoFocus
    selectTextOnFocus
    @change="(e) => emit('update:modelValue', e.value)"
    @submit="emit('commit')"
    @blur="emit('commit')"
  />
</template>
