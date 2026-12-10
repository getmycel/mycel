<script setup lang="ts">
// A list of options another control drives, in the popup surface: the block
// menu under the caret, whose arrows and Enter stay in the editor. One row is
// highlighted (`active`); a press picks a row. Each row has a label and an
// optional hint at its end (`==`, `#table`).
//
// A long list scrolls inside the popup, and the highlighted row is kept in
// sight as the arrows move it (they wrap, so it can jump from the first row
// to the last).
import { Scroll, Text, View, type ScrollRef } from "nsh"
import { Button } from "nsh/base"
import { ref, watch } from "nsh-vue"
import { WASH } from "./motion"
import { MENU_LABEL, MENU_SHORTCUT, POPUP } from "./styles"

export interface Option {
  key: string
  label: string
  hint?: string
}

const props = defineProps<{ options: readonly Option[]; active: number; label: string; testID?: string }>()
const emit = defineEmits<{ pick: [index: number] }>()

/** A row's height (`h-7`) and how many rows show before the list scrolls. */
const ROW_HEIGHT = 28
const VISIBLE_ROWS = 10
const VIEWPORT = ROW_HEIGHT * VISIBLE_ROWS

const ROW = `h-7 flex-row items-center gap-3 rounded-(--radius-sm) px-2 ${WASH} hover:bg-accent active:bg-foreground/10`

const scroller = ref<ScrollRef>()
let offset = 0
const scrolled = (e: { offset: { y: number } }) => {
  offset = e.offset.y
}

/** The offset that shows row `index`, moving as little as it can from `from`. */
function offsetShowing(index: number, from: number): number {
  const top = index * ROW_HEIGHT
  if (top < from) return top
  if (top + ROW_HEIGHT > from + VIEWPORT) return top + ROW_HEIGHT - VIEWPORT
  return from
}

watch(
  () => [props.active, props.options] as const,
  ([active], old) => {
    // A new list (another query) starts at its top.
    const from = old && old[1] !== props.options ? 0 : offset
    const next = offsetShowing(active, from)
    if (next === offset) return
    offset = next
    scroller.value?.scrollTo({ y: next, animated: false })
  },
)
</script>

<template>
  <View :testID="props.testID" :class="POPUP" role="list" :accessibilityLabel="props.label">
    <Scroll ref="scroller" :style="{ maxHeight: VIEWPORT }" @scroll="scrolled">
      <Button
        v-for="(option, index) in props.options"
        :key="option.key"
        :testID="`option:${option.key}`"
        :class="[ROW, index === props.active ? 'bg-accent' : '']"
        :selected="index === props.active"
        :accessibilityLabel="option.label"
        @press="emit('pick', index)"
      >
        <Text :class="MENU_LABEL">{{ option.label }}</Text>
        <Text v-if="option.hint" :class="`${MENU_SHORTCUT} font-mono`">{{ option.hint }}</Text>
      </Button>
    </Scroll>
  </View>
</template>
