<script setup lang="ts">
// The header's compile status for the focused pane, as main's status line: an
// errors chip that selects the first error's block when pressed, "Compiling…"
// once a compile has run for a moment, what a compile couldn't fetch, or
// "Compiled in N ms". Not a live region: it changes on every compile, and
// screen readers would hear every keystroke.
import { Text } from "nsh"
import { computed } from "vue"
import Chip from "../ui/Chip.vue"
import { focusedPreview } from "./registry"

const compile = computed(() => focusedPreview()?.session.compile ?? null)
const errors = computed(() => compile.value?.errors.value.length ?? 0)
const compiling = computed(() => compile.value?.compiling.value ?? false)
const label = computed(() => `${errors.value} ${errors.value === 1 ? "error" : "errors"}`)
/** The quiet line once a compile has finished: what it couldn't load, that it failed, or how long it took. */
const status = computed(() => {
  const c = compile.value
  if (!c || !c.settled.value) return ""
  if (c.failure.value !== null || !c.ok.value) return "Couldn't compile"
  const details = c.details.value
  if (!details) return ""
  if (details.unresolved.length) return `Couldn't load ${details.unresolved.join(", ")}`
  return `Compiled in ${Math.round(details.millis)} ms`
})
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
  <Text v-else-if="status" testID="compile-status" class="min-w-0 line-clamp-1 text-xs text-muted-foreground">{{ status }}</Text>
</template>
