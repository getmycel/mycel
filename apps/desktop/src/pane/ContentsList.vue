<script setup lang="ts">
// The rail's Contents tab: the page's headings, indented by level and
// numbered as Typst prints them, with the one the reader is at marked.
import { Scroll } from "nsh"
import ListRow from "../ui/ListRow.vue"
import { entryKey, type OutlineEntry } from "./outline"

const props = defineProps<{
  entries: readonly OutlineEntry[]
  /** The key (`entryKey`) of the heading the reader is at. */
  active: string | null
}>()
const emit = defineEmits<{ jump: [entry: OutlineEntry] }>()
</script>

<template>
  <Scroll testID="contents-list" role="navigation" accessibilityLabel="Contents" class="min-h-0 flex-1" contentClass="gap-px p-1">
    <ListRow
      v-for="entry in props.entries"
      :key="entryKey(entry)"
      :testID="`contents-entry:${entryKey(entry)}`"
      :label="entry.text"
      :prefix="entry.number"
      :level="entry.level - 1"
      :current="entryKey(entry) === props.active"
      @press="emit('jump', entry)"
    />
  </Scroll>
</template>
