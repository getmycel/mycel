<script setup lang="ts">
// A pane's editor area with the page's files (main's `useShownFile.ts` in
// `PageView.vue`): the main document (its default slot), or the file the
// rail's Files tab picked. A chapter the document includes opens in a block
// editor under the bar "Chapter · <path>" with "Back to main.typ"; another
// text file as text; anything else as an asset. The main document's editor
// stays mounted, hidden, so its undo and the pane's preview wiring stay.
// Another page in the pane shows its main document again.
import { Text, View } from "nsh"
import { computed, onUnmounted, watch } from "vue"
import { holdPreview, previewFor, releasePreview } from "../preview/registry"
import type { PaneContext } from "../shell/layout"
import Button from "../ui/Button.vue"
import AssetFileView from "./AssetFileView.vue"
import ChapterView from "./ChapterView.vue"
import type { PageFileEntry } from "./pageFiles"
import { includedPaths, showFile, shownKind, shownPath } from "./shownFile"
import SourceFileView from "./SourceFileView.vue"

const props = defineProps<{
  pane: PaneContext
  /** The page whose files these are; without one there are none to show. */
  pageId: string | null
  /** The page's files besides `main.typ`. */
  files: readonly PageFileEntry[]
  /** The main document's Typst: what it includes, while no compile has said. */
  source: string
}>()

// Held for the view's life, so it is the one the pane's preview compiles in.
const { session } = previewFor(props.pane.key)
holdPreview(props.pane.key)
onUnmounted(() => releasePreview(props.pane.key))

/** The chapters: what the last compile read through `#include`, and what the source includes as written. */
const includes = computed(() => [...(session.compile.details.value?.includes ?? []), ...includedPaths(props.source)])
const path = computed(() => (props.pageId === null ? null : shownPath(props.pane.key)))
const kind = computed(() => shownKind(path.value, props.files, includes.value))

// Another page in the pane: its main document.
watch(
  () => props.pageId,
  () => showFile(props.pane.key, null),
)

const back = () => showFile(props.pane.key, null)
</script>

<template>
  <View class="flex-1">
    <View v-if="kind === 'blocks'" class="flex-1">
      <View testID="chapter-bar" class="h-10 flex-row items-center gap-2 border-b border-border bg-card ps-3 pe-2">
        <Text class="text-sm text-muted-foreground">Chapter ·</Text>
        <Text testID="chapter-path" class="min-w-0 flex-1 line-clamp-1 font-mono text-sm text-foreground">{{ path }}</Text>
        <Button testID="back-to-main" label="Back to main.typ" variant="outline" size="sm" @press="back" />
      </View>
      <!-- A new editor for each chapter, so undo stays within it. -->
      <ChapterView v-for="p in [path ?? '']" :key="p" :pane="props.pane" :pageId="props.pageId ?? ''" :path="p" />
    </View>
    <View v-else-if="kind === 'text'" class="flex-1">
      <SourceFileView v-for="p in [path ?? '']" :key="p" :pane="props.pane" :pageId="props.pageId ?? ''" :path="p" />
    </View>
    <View v-else-if="kind === 'asset'" class="flex-1">
      <AssetFileView v-for="p in [path ?? '']" :key="p" :pageId="props.pageId ?? ''" :path="p" />
    </View>
    <View :class="kind === 'main' ? 'flex-1' : 'hidden'">
      <slot />
    </View>
  </View>
</template>
