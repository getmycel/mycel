<script setup lang="ts">
// A row of a list in a side panel (the document rail's headings and files):
// one pressable line, indented by `level`, the current one marked. Its label
// takes the room, a detail and a trailing tag (`end` slot) sit after it.
import { Text } from "nsh"
import { Button as BaseButton } from "nsh/base"
import { computed } from "vue"
import { WASH } from "./motion"
import { FOCUS } from "./styles"

const props = withDefaults(
  defineProps<{
    label: string
    /** The nesting depth, 0 for the first (a heading's level less one). */
    level?: number
    /** The row the reader is at (a heading) or the file shown. */
    current?: boolean
    /** Dimmed: a file nothing includes. */
    dim?: boolean
    /** A mono face, for file names. */
    mono?: boolean
    /** Takes the room of a row with a button beside it. */
    fill?: boolean
    /** A number or short detail before the label (`2.1`). */
    prefix?: string
    testID?: string
  }>(),
  { level: 0 },
)
const emit = defineEmits<{ press: [] }>()

/** One indent step per level, 12pt. */
const style = computed(() => ({ paddingLeft: 8 + (props.level ?? 0) * 12 }))
const frame = computed(
  () =>
    `min-h-7 flex-row items-center gap-1.5 rounded-(--radius-sm) border-l-2 border-transparent py-1 pr-2 ${WASH} ${FOCUS} hover:bg-foreground/6 active:bg-foreground/12 selected:border-primary selected:bg-accent${props.dim ? " opacity-70" : ""}${props.fill ? " min-w-0 flex-1" : ""}`,
)
const text = computed(
  () => `min-w-0 shrink text-sm ${props.mono ? "font-mono " : ""}${props.current ? "font-semibold text-foreground" : "text-muted-foreground"}`,
)
</script>

<template>
  <BaseButton
    :testID="props.testID"
    :class="frame"
    :style="style"
    :selected="props.current"
    :accessibilityLabel="props.prefix ? `${props.prefix} ${props.label}` : props.label"
    @press="emit('press')"
  >
    <Text v-if="props.prefix" class="text-sm text-muted-foreground">{{ props.prefix }}</Text>
    <Text :class="`${text} line-clamp-1`">{{ props.label }}</Text>
    <slot name="end" />
  </BaseButton>
</template>
