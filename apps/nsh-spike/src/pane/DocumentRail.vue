<script setup lang="ts">
// The document rail beside the editor: two tabs, Contents (the page's
// headings) and Files (the page's files, with a badge counting the unused
// ones). A tab shows only when it has something to show (the Files… command asks
// for Files anyway); with neither there is no rail. Folded, the rail is a 36pt
// strip of buttons that open it at a tab. Its tab, fold and width are one choice
// for every pane, remembered.
import { Text, View } from "nsh"
import { computed } from "vue"
import Chip from "../ui/Chip.vue"
import IconButton from "../ui/IconButton.vue"
import Segmented from "../ui/Segmented.vue"
import type { IconName } from "../ui/icons"
import ContentsList from "./ContentsList.vue"
import FilesList from "./FilesList.vue"
import { fileGroups, unusedRows } from "./fileGroups"
import type { PickedBytes } from "../library/pick"
import type { PageFileEntry } from "./pageFiles"
import type { OutlineEntry } from "./outline"
import { railTab, railWidth, type RailTab } from "./prefs"

const props = defineProps<{
  /** The headings, numbered as Typst prints them; a list of fewer than two isn't offered. */
  outline: readonly OutlineEntry[]
  /** The key of the heading the reader is at. */
  active: string | null
  /** The page's files besides `main.typ`; none means no Files tab. */
  entries: readonly PageFileEntry[]
  includes: readonly string[]
  used: ReadonlySet<string> | null
  /** The shown file's path, `null` for the main document. */
  current: string | null
  /** The entry count of each bibliography read so far. */
  bibEntries?: ReadonlyMap<string, number>
  /** Whether it shows as its strip. */
  folded: boolean
  /** The Files tab shows even with no files (the Files… command asked for it), so Add files… is reachable. */
  forceFiles?: boolean
}>()
const emit = defineEmits<{
  jump: [entry: OutlineEntry]
  show: [path: string | null]
  fold: [folded: boolean]
  add: [files: PickedBytes[]]
  remove: [paths: string[]]
  failed: [message: string]
}>()

const hasContents = computed(() => props.outline.length >= 2)
const hasFiles = computed(() => props.entries.length > 0 || props.forceFiles === true)
/** The tab shown: the chosen one, or the other when the chosen one has nothing. */
const tab = computed<RailTab>(() => {
  if (railTab.get() === "contents") return hasContents.value ? "contents" : "files"
  return hasFiles.value ? "files" : "contents"
})
const tabs = computed(() => {
  const list: { id: RailTab; label: string; icon: IconName }[] = []
  if (hasContents.value) list.push({ id: "contents", label: "Contents", icon: "contents" })
  if (hasFiles.value) list.push({ id: "files", label: "Files", icon: "file" })
  return list
})
const unused = computed(() => unusedRows(fileGroups(props.entries, props.includes, props.used)).length)

const choose = (next: RailTab) => {
  railTab.set(next)
  emit("fold", false)
}
</script>

<template>
  <!-- A root of its own: a root `v-if` is evaluated by the slot that made the rail, which would make it again at every change of its tabs. -->
  <View class="flex-row">
  <!-- Folded: one button per tab opens the rail there. -->
  <View v-if="tabs.length && props.folded" testID="rail" accessibilityLabel="Document" class="w-9 items-center gap-1 border-l border-border bg-card py-1">
    <View v-for="t in tabs" :key="t.id" class="relative">
      <IconButton
        :testID="`rail-open:${t.id}`"
        :icon="t.icon"
        :label="t.id === 'files' && unused ? `Show files (${unused} unused)` : `Show ${t.label.toLowerCase()}`"
        @press="() => choose(t.id)"
      />
      <View v-if="t.id === 'files' && unused" class="pointer-events-none absolute right-0.5 top-0.5 size-2 rounded-full bg-warn" accessibilityElementsHidden />
    </View>
  </View>

  <View
    v-else-if="tabs.length"
    testID="rail"
    accessibilityLabel="Document"
    class="border-l border-border bg-card"
    :style="{ width: railWidth.get() }"
  >
    <View class="h-8 flex-row items-center gap-1 border-b border-border pl-1 pr-0.5">
      <Segmented
        v-if="tabs.length > 1"
        testID="rail-tab"
        :modelValue="tab"
        :options="tabs.map((t) => ({ value: t.id, label: t.label }))"
        accessibilityLabel="Document"
        size="sm"
        @update:modelValue="(value) => railTab.set(value as RailTab)"
      />
      <Text v-else class="px-2 text-xs font-semibold text-muted-foreground">{{ tabs[0]?.label }}</Text>
      <Chip v-if="unused && hasFiles" testID="unused-badge" :label="`${unused} unused`" tone="warn" />
      <View class="flex-1" />
      <IconButton testID="rail-fold" icon="chevron" size="sm" label="Fold contents and files" @press="() => emit('fold', true)" />
    </View>
    <ContentsList v-if="tab === 'contents'" :entries="props.outline" :active="props.active" @jump="(entry) => emit('jump', entry)" />
    <FilesList
      v-else
      :entries="props.entries"
      :includes="props.includes"
      :used="props.used"
      :current="props.current"
      :bibEntries="props.bibEntries"
      @show="(path) => emit('show', path)"
      @add="(files) => emit('add', files)"
      @remove="(paths) => emit('remove', paths)"
      @failed="(message) => emit('failed', message)"
    />
  </View>
  </View>
</template>
