<script setup lang="ts">
// The rail's Files tab: the main document, the chapters it includes in
// reading order, other `.typ` files nothing includes, text sources, assets
// and bundled packages. A row says when the last compile didn't read the
// file ("Not used"). Pressing a row asks the pane to show that file; the list
// only says what to do, the pane does it.
import { Scroll, Text, View } from "nsh"
import { computed } from "vue"
import ListRow from "../ui/ListRow.vue"
import { fileGroups, unusedRows } from "./fileGroups"
import type { PageFileEntry } from "./pageFiles"

const props = defineProps<{
  entries: readonly PageFileEntry[]
  /** The `.typ` files the main document includes, in reading order. */
  includes: readonly string[]
  /** Paths the last settled compile read; `null` while the document has errors. */
  used: ReadonlySet<string> | null
  /** The shown file's path; `null` for the main document. */
  current: string | null
}>()
const emit = defineEmits<{
  /** Show a file (`null`: the main document). */
  show: [path: string | null]
}>()

const groups = computed(() => fileGroups(props.entries, props.includes, props.used))
const unused = computed(() => unusedRows(groups.value).length)
const info = computed(() => {
  if (props.used === null) return "Whether files are used shows once the document compiles without errors."
  return unused.value ? `${unused.value} ${unused.value === 1 ? "file" : "files"} not used.` : "A file is used when the document reads it."
})
</script>

<template>
  <View class="min-h-0 flex-1">
    <Scroll testID="files-list" role="navigation" accessibilityLabel="Page files" class="min-h-0 flex-1" contentClass="gap-px p-1">
      <ListRow testID="file:main.typ" label="main.typ" mono :current="props.current === null" @press="emit('show', null)">
        <template #end><Text class="ml-auto text-xs text-muted-foreground">entry</Text></template>
      </ListRow>
      <View v-for="group in groups" :key="group.id" :testID="`file-group:${group.id}`" class="gap-px">
        <Text role="header" class="px-2 pt-2 pb-1 text-xs font-semibold text-muted-foreground">{{ group.label }}</Text>
        <ListRow
          v-for="row in group.rows"
          :key="row.path"
          :testID="`file:${row.path}`"
          :label="row.label"
          mono
          :dim="group.dimmed"
          :current="!row.package && props.current === row.path"
          @press="!row.package && emit('show', row.path)"
        >
          <template #end>
            <Text v-if="row.detail" class="ml-auto text-xs text-muted-foreground">{{ row.detail }}</Text>
            <Text v-if="row.unused" :testID="`unused:${row.path}`" class="text-xs text-warn">Not used</Text>
          </template>
        </ListRow>
      </View>
    </Scroll>
    <View class="border-t border-border p-2">
      <Text testID="files-info" class="text-xs text-muted-foreground">{{ info }}</Text>
    </View>
  </View>
</template>
