<script setup lang="ts">
// A chapter the main document includes, in a block editor of its own (main's
// chapter in `PageView.vue`): its Typst read into blocks, and the blocks
// written back as Typst after a pause in typing, only once something changed
// (opening a chapter doesn't rewrite it). The pane's preview compiles again
// with it.
//
// Main keeps an opened chapter as blocks in the page (a Y.XmlFragment); here
// it stays text, so this editor's own looks (rendered calls) and the preview's
// crops aren't shown: it has no pane of its own (`pane` is the main editor's).
// A chapter Typst can't read as blocks opens as text.
import { View, Text } from "nsh"
import { Typst } from "mycel-native"
import { onUnmounted, shallowRef, watch } from "vue"
import Editor from "../editor/Editor.vue"
import { previewFor } from "../preview/registry"
import type { PaneContext } from "../shell/layout"
import { createFileWriter, readPageText, type FileWriter } from "./fileViews"
import SourceFileView from "./SourceFileView.vue"

const props = defineProps<{ pane: PaneContext; pageId: string; path: string }>()

/** The chapter as blocks; `undefined` while it loads, `null` once it is gone from the page. */
const blocks = shallowRef<string | null | undefined>(undefined)
/** Typst couldn't read the chapter as blocks. */
const asText = shallowRef(false)
let writer: FileWriter | undefined
/** The Typst the blocks give as the editor last had them: a change that gives the same isn't written. */
let written: string | undefined

watch(
  () => [props.pageId, props.path] as const,
  async ([id, path]) => {
    const text = await readPageText(id, path)
    if (id !== props.pageId || path !== props.path) return
    if (text === null) {
      blocks.value = null
      return
    }
    try {
      blocks.value = Typst.toBlocks(text)
    } catch (error) {
      console.warn(`couldn't read ${path} as blocks:`, error)
      asText.value = true
      return
    }
    writer = createFileWriter(id, path, text, { saved: () => previewFor(props.pane.key).session.compile.flush() })
  },
  { immediate: true },
)

const ready = (json: string) => (written = Typst.toTypst(json))
function changed(json: string) {
  const typst = Typst.toTypst(json)
  if (typst === written) return
  written = typst
  writer?.write(typst)
}

onUnmounted(() => void writer?.flush())
</script>

<template>
  <View testID="chapter-file" class="flex-1" role="group" :accessibilityLabel="`Chapter ${props.path}`">
    <SourceFileView v-if="asText" :pane="props.pane" :pageId="props.pageId" :path="props.path" />
    <View v-else-if="blocks === null" class="flex-1 items-center justify-center p-4">
      <Text class="text-sm text-muted-foreground">This file is no longer on the page.</Text>
    </View>
    <Editor v-else-if="blocks !== undefined" :content="blocks ?? ''" :pageId="props.pageId" @ready="ready" @change="changed" />
  </View>
</template>
