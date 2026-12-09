<script setup lang="ts">
// The header's compile status for the focused pane: an errors chip that
// selects the first error's block when pressed, or "Compiling…" once a
// compile has run for a moment. Nothing while all is well.
import { Text } from "nsh"
import { computed } from "vue"
import Chip from "../ui/Chip.vue"
import { focusedPreview } from "./registry"

const errors = computed(() => focusedPreview()?.session.compile.errors.value.length ?? 0)
const compiling = computed(() => focusedPreview()?.session.compile.compiling.value ?? false)
const label = computed(() => `${errors.value} ${errors.value === 1 ? "error" : "errors"}`)
</script>

<template>
  <Chip
    v-if="errors > 0"
    testID="errors-chip"
    :label="label"
    tone="danger"
    icon="warning"
    pressable
    @press="() => void focusedPreview()?.jumps.revealFirstError()"
  />
  <Text v-else-if="compiling" testID="compiling" class="text-xs text-muted-foreground">Compiling…</Text>
</template>
