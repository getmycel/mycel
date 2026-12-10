<script setup lang="ts">
// A text file of the page (main's `SourceFileView.vue`): a bibliography,
// data, a `.typ` the document doesn't include, as plain text in a code
// editor. Typing is saved after a pause (`fileViews.ts`), and the pane's
// preview compiles again with it. A `.bib` lists the entries it defines
// beside the text (below it in a narrow pane), following the typing after a
// pause. A change made to the file elsewhere shows when this view saves
// (`fileViews.ts`), placed into the text without moving the caret's line.
import { Scroll, Text, View } from "nsh"
import type { EditorRef } from "nsh/base"
import { computed, onUnmounted, shallowRef, watch } from "vue"
import { parseBibtex, type ReferenceTarget } from "../editor/refs/bibtex"
import { previewFor } from "../preview/registry"
import type { PaneContext } from "../shell/layout"
import { editorSideWidth } from "../shell/sizes"
import type { TextEdit } from "../source/sync"
import { textEdit } from "../source/sync"
import { PositionMap } from "../source/text"
import CodeEditor from "../ui/CodeEditor.vue"
import { createFileWriter, isBibFile, readPageText, rebaseEdit, type FileWriter } from "./fileViews"

const props = defineProps<{ pane: PaneContext; pageId: string; path: string }>()

/** How long typing pauses before the entry list follows (a large file isn't parsed per key). */
const PARSE_DELAY = 200
/** The editor side's width from which the entries stand beside the text. */
const SIDE_BY_SIDE = 640

/** The file's text as read; `undefined` while it loads, `null` once it is gone from the page. */
const initial = shallowRef<string | null | undefined>(undefined)
const entries = shallowRef<readonly ReferenceTarget[]>([])
const bib = computed(() => isBibFile(props.path))
const beside = computed(() => (editorSideWidth(props.pane.key) ?? 0) >= SIDE_BY_SIDE)
const count = computed(() => (entries.value.length === 1 ? "1 entry" : `${entries.value.length} entries`))

let writer: FileWriter | undefined
let editor: EditorRef | undefined
/** The text as the editor has it. */
let text = ""
let parseTimer: ReturnType<typeof setTimeout> | undefined
const listEntries = (text: string) => (entries.value = bib.value ? parseBibtex(text) : [])

// The view is made again for another file (`PaneFileView.vue` keys it by path): one read.
watch(
  () => [props.pageId, props.path] as const,
  async ([id, path]) => {
    const read = await readPageText(id, path)
    if (id !== props.pageId || path !== props.path) return
    if (read !== null) {
      text = read
      writer = createFileWriter(id, path, read, { saved: () => previewFor(props.pane.key).session.compile.flush(), outside })
      listEntries(read)
    }
    initial.value = read
  },
  { immediate: true },
)

function changed(value: string) {
  text = value
  writer?.write(value)
  if (!bib.value) return
  clearTimeout(parseTimer)
  parseTimer = setTimeout(() => listEntries(value), PARSE_DELAY)
}

/** The file changed elsewhere by `edit` to `against`: into the editor, past what was typed since (unless typed at the same place). */
function outside(edit: TextEdit, against: string) {
  const typed = textEdit(against, text)
  const at = typed ? rebaseEdit(edit, typed) : edit
  if (!at || !editor) return
  editor.edit([{ range: new PositionMap(text).range(at.from, at.to), text: at.insert }])
}

const ready = (ref: EditorRef) => (editor = ref)

onUnmounted(() => {
  clearTimeout(parseTimer)
  void writer?.flush()
})
</script>

<template>
  <View testID="source-file" class="flex-1 bg-background" role="group" accessibilityLabel="Source file">
    <View class="h-10 flex-row items-center border-b border-border px-3">
      <Text class="min-w-0 flex-1 line-clamp-1 font-mono text-sm font-semibold text-foreground">{{ props.path }}</Text>
    </View>
    <View v-if="initial === null" class="flex-1 items-center justify-center p-4">
      <Text class="text-sm text-muted-foreground">This file is no longer on the page.</Text>
    </View>
    <View v-else-if="initial !== undefined" :class="beside ? 'flex-1 flex-row' : 'flex-1'">
      <CodeEditor
        testID="source-file-text"
        :initial="initial ?? ''"
        :accessibilityLabel="props.path"
        autoFocus
        @ready="ready"
        @change="changed"
        @blur="() => void writer?.flush()"
      />
      <View
        v-if="bib"
        testID="bib-entries"
        role="region"
        accessibilityLabel="Bibliography entries"
        :class="beside ? 'w-64 border-l border-border bg-card' : 'max-h-56 border-t border-border bg-card'"
      >
        <Text testID="bib-count" role="header" class="px-3 pt-3 pb-1 text-xs font-semibold uppercase text-muted-foreground">{{ count }}</Text>
        <Text v-if="!entries.length" class="px-3 pb-3 text-sm text-muted-foreground">No entries yet.</Text>
        <Scroll v-else contentClass="gap-2 px-3 pb-3">
          <View v-for="entry in entries" :key="entry.key" :testID="`bib-entry:${entry.key}`" class="gap-0.5">
            <Text class="font-mono text-xs text-primary">{{ entry.key }}</Text>
            <Text class="text-sm text-foreground">{{ entry.text }}</Text>
            <Text v-if="entry.detail" class="text-xs text-muted-foreground">{{ entry.detail }}</Text>
          </View>
        </Scroll>
      </View>
    </View>
  </View>
</template>
