<script setup lang="ts">
// A `@key` reference in the text: what it points at (the cited work, the
// section or figure) in place of the key; a key nothing has is marked. Ctrl or
// Command with a click goes to the block a label is on (a plain click opens
// the atom's source, `edit`). The document keeps `@key`.
import { Text, View } from "nsh"
import { computed } from "vue"
import type { ResolvedReference } from "./controller"

const props = defineProps<{ reference: ResolvedReference }>()
const emit = defineEmits<{ jump: [path: readonly number[]]; edit: [] }>()

const path = computed(() => props.reference.target?.path)
const tone = computed(() =>
  props.reference.unknown ? "border-destructive/60 text-destructive" : "border-transparent text-primary",
)

function released(e: { modifiers: { control: boolean; platform: boolean } }) {
  const to = path.value
  if (e.modifiers.control || e.modifiers.platform) {
    if (to) emit("jump", to)
  } else emit("edit")
}
</script>

<template>
  <View
    testID="reference"
    :accessibilityLabel="props.reference.unknown ? `${props.reference.text}, not found` : props.reference.text"
    :class="`rounded border px-1 ${tone}`"
    @mouseUp="released"
  >
    <Text :class="`text-sm ${props.reference.unknown ? 'underline decoration-dotted' : ''}`">{{ props.reference.text }}</Text>
  </View>
</template>
