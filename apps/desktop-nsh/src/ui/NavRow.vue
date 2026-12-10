<script setup lang="ts">
// A row of a navigation list in the sidebar: the pages tree, Starred, Recent,
// open files, a folder's documents. An optional disclosure at the start (a
// folder opens and closes), an icon and a label that press as one control,
// and an `end` slot for what belongs to the row (its ⋯ menu, a dirty dot).
// The current row is filled; `dropInside` outlines the row a drag would drop
// into.
import { Text, View } from "nsh"
import { Button as BaseButton } from "nsh/base"
import { computed } from "vue"
import Icon from "./Icon.vue"
import IconButton from "./IconButton.vue"
import type { IconName } from "./icons"
import { WASH } from "./motion"
import { FOCUS } from "./styles"
import Tooltip from "./Tooltip.vue"

const props = defineProps<{
  label: string
  icon: IconName
  /** Tints the icon with the disk color: a file or folder on disk, not a page of the workspace. */
  disk?: boolean
  /** Nesting depth: 14pt each. */
  depth?: number
  /** Show a disclosure: `"open"` or `"closed"`; `"none"` keeps its room so labels line up; leave it out for a flat list. */
  disclosure?: "open" | "closed" | "none"
  /** The disclosure's accessible name ("Collapse Notes"). */
  disclosureLabel?: string
  /** The page the window shows. */
  current?: boolean
  dropInside?: boolean
  /** The row being dragged. */
  dragging?: boolean
  /** Shown on hover (a path). */
  tooltip?: string
  testID?: string
}>()
const emit = defineEmits<{ press: [side: boolean]; toggle: [] }>()

/** Ctrl or ⌘ was held as the pointer went down: the press opens beside (a button's press carries no modifiers). */
let side = false
function noteModifiers(e: { modifiers: { control: boolean; platform: boolean } }) {
  side = e.modifiers.control || e.modifiers.platform
}
function pressed() {
  const beside = side
  side = false
  emit("press", beside)
}

const frame = computed(
  () =>
    `group h-7 flex-row items-center rounded-(--radius-sm) pr-1 ${WASH} ` +
    (props.current ? "bg-sidebar-accent " : "hover:bg-foreground/6 ") +
    (props.dropInside ? "ring-2 ring-ring " : "") +
    (props.dragging ? "opacity-50" : ""),
)
const inset = computed(() => ({ paddingLeft: 2 + (props.depth ?? 0) * 14 }))
const label = computed(() => `min-w-0 flex-1 line-clamp-1 text-sm ${props.current ? "font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground"}`)
const chevron = computed<IconName>(() => (props.disclosure === "open" ? "chevron-down" : "chevron"))
</script>

<template>
  <View :class="frame" :style="inset" @touchStartCapture="noteModifiers">
    <IconButton
      v-if="props.disclosure === 'open' || props.disclosure === 'closed'"
      :testID="props.testID ? `${props.testID}:toggle` : undefined"
      :icon="chevron"
      :label="props.disclosureLabel ?? 'Expand'"
      size="sm"
      :expanded="props.disclosure === 'open'"
      @press="emit('toggle')"
    />
    <View v-else-if="props.disclosure === 'none'" class="size-6" />
    <BaseButton
      :testID="props.testID"
      :class="`h-7 flex-1 flex-row items-center gap-2 rounded-(--radius-sm) px-1 ${FOCUS}`"
      :accessibilityLabel="props.label"
      :accessibilityState="{ selected: !!props.current }"
      @press="pressed"
    >
      <template #tooltip><Tooltip :text="props.tooltip ?? ''" /></template>
      <Icon :name="props.icon" size="sm" :tone="props.disk ? 'disk' : 'muted-foreground'" />
      <Text :class="label">{{ props.label }}</Text>
    </BaseButton>
    <slot name="end" />
  </View>
</template>
