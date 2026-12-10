<script setup lang="ts">
// A list of options another control drives, in the popup surface: the block
// menu under the caret, whose arrows and Enter stay in the editor. One row is
// highlighted (`active`); a press picks a row. Each row has a label and an
// optional hint at its end (`==`, `#table`).
import { Text, View } from "nsh"
import { Button } from "nsh/base"
import { WASH } from "./motion"
import { MENU_LABEL, MENU_SHORTCUT, POPUP } from "./styles"

export interface Option {
  key: string
  label: string
  hint?: string
}

const props = defineProps<{ options: readonly Option[]; active: number; label: string; testID?: string }>()
const emit = defineEmits<{ pick: [index: number] }>()

const ROW = `h-7 flex-row items-center gap-3 rounded-(--radius-sm) px-2 ${WASH} hover:bg-accent active:bg-foreground/10`
</script>

<template>
  <View :testID="props.testID" :class="`${POPUP} max-h-72`" role="list" :accessibilityLabel="props.label">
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
  </View>
</template>
