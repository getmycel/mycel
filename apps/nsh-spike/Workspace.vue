<script setup lang="ts">
// The window: the file bar, the workspace's pages in a sidebar, and the
// document shown, a file or a page, in the block editor with its live
// preview beside it. Opening a file shows it; pressing a page shows that.
import { Text, View } from "nsh"
import { Typst } from "mycel-native"
import { computed, watch } from "vue"
import Editor from "./src/editor/Editor.vue"
import { ENGINE, useDocument } from "./src/files/document"
import FileBar from "./src/files/FileBar.vue"
import PageTree from "./src/pages/PageTree.vue"
import { PAGE_ENGINE, usePages } from "./src/pages/pages"
import Preview from "./Preview.vue"

const doc = useDocument()
const pages = usePages()
const { page, readOnly } = pages
/** The open page's blocks (`v-if` narrowing doesn't reach its children). */
const blocks = computed(() => page.value?.blocks ?? "")

// A file opened (or reloaded) is what shows.
watch(doc.generation, () => pages.close())

/** What the read-only notice says, `null` while the page takes edits. */
const notice = computed(() => {
  const reason = readOnly.value
  if (reason === null || reason === "checking") return null
  return `Read-only here: the editor would change this page (at ${reason}), so edits aren't written.`
})
</script>

<template>
  <View class="flex-1 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] bg-background">
    <FileBar :doc="doc" />
    <View class="flex-1 flex-row">
      <!-- Without a workspace (no data folder) there is no sidebar. -->
      <PageTree v-if="!pages.error.value || pages.list.value.length" :pages="pages" :selected="page?.id ?? null" @open="(id) => pages.open(id)" />
      <!-- A page: its editor writes to Yjs once checked. -->
      <View v-if="page" class="flex-1">
        <View v-if="notice" testID="read-only" class="border-b border-border bg-muted px-4 py-2">
          <Text class="text-sm text-muted-foreground">{{ notice }}</Text>
        </View>
        <View class="flex-1 flex-row">
          <Editor
            v-for="generation in [pages.generation.value]"
            :key="generation"
            :content="blocks"
            :editable="readOnly === null"
            @ready="pages.ready"
            @change="pages.edit"
          />
          <View class="w-px bg-border" />
          <Preview :source="pages.source.value" :engine="PAGE_ENGINE" />
        </View>
      </View>
      <!-- A file: a new editor for each one opened, so undo stays within it. -->
      <View v-else class="flex-1 flex-row">
        <Editor
          v-for="generation in [doc.generation.value]"
          :key="generation"
          :content="Typst.toBlocks(doc.source.value)"
          @change="(blocks) => (doc.source.value = Typst.toTypst(blocks))"
        />
        <View class="w-px bg-border" />
        <Preview :source="doc.source.value" :engine="ENGINE" />
      </View>
    </View>
  </View>
</template>
