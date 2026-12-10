<script setup lang="ts">
// The toolbar over selected text (main's `FormatBubble.vue`): each mark as a
// toggle showing whether it is on, the text colour as a menu of Typst's named
// colours, and the link editor. The buttons run on the editor and leave it
// the keyboard. Alt+F10 in the editor puts the keys on the buttons
// (`toolbarKeys.ts`): `marked` is the one they act on, drawn with a ring.
import { View } from "nsh"
import { computed } from "vue"
import ActionMenu from "../ui/ActionMenu.vue"
import IconButton from "../ui/IconButton.vue"
import type { MenuEntry } from "../ui/types"
import { FORMAT_BUTTONS, FORMAT_MARKS, MARK_BUTTONS, TYPST_COLORS, type FormatMark, type FormatState } from "./format"

const props = defineProps<{
  format: FormatState
  /** The button the keys are on (`FORMAT_BUTTONS` order), `null` while they are the text's. */
  marked?: number | null
  /** Bumped to open the colour menu from the keyboard. */
  colorRequest?: number
}>()
const emit = defineEmits<{ toggle: [mark: FormatMark]; color: [color: string | null]; link: [] }>()

const colors = computed<MenuEntry[]>(() => [
  { id: "none", label: "None", checked: props.format.color === null },
  { separator: true },
  ...TYPST_COLORS.map((color) => ({ id: color, label: color, checked: props.format.color === color })),
])
</script>

<template>
  <View testID="format-bubble" class="flex-row items-center gap-0.5 rounded-(--radius-lg) border border-border bg-popover p-1 shadow-lg" role="toolbar" accessibilityLabel="Formatting">
    <IconButton
      v-for="mark in FORMAT_MARKS"
      :key="mark"
      :testID="`format:${mark}`"
      :icon="MARK_BUTTONS[mark].icon"
      :label="MARK_BUTTONS[mark].label"
      :shortcut="MARK_BUTTONS[mark].shortcut"
      :selected="props.format.active[mark]"
      :marked="props.marked === FORMAT_BUTTONS.indexOf(mark)"
      size="sm"
      @press="emit('toggle', mark)"
    />
    <ActionMenu
      testID="format:color"
      :items="colors"
      label="Text colour (#text(fill))"
      icon="palette"
      :marked="props.marked === FORMAT_BUTTONS.indexOf('color')"
      :openRequest="props.colorRequest ?? 0"
      size="sm"
      @select="(id) => emit('color', id === 'none' ? null : id)"
    />
    <IconButton
      testID="format:link"
      icon="link"
      :label="props.format.href ? 'Edit link' : 'Link'"
      shortcut="mod+k"
      :selected="props.format.href !== null"
      :marked="props.marked === FORMAT_BUTTONS.indexOf('link')"
      size="sm"
      @press="emit('link')"
    />
  </View>
</template>
