<script setup lang="ts">
// The block editor alone, for `editor.test.tsx`: a document from Typst, and
// under it the Typst the editor's document writes, which the tests read.
import { Text, View } from "nsh"
import { Typst } from "mycel-native"
import { computed, ref } from "vue"
import Editor from "../Editor.vue"

const START = "= Notes\n\nHello\n"
const content = Typst.toBlocks(START)
const source = ref(START)
/** What the tests read: `source:` and the document as Typst. */
const shown = computed(() => `source:\n${source.value}`)

function changed(blocks: string) {
  source.value = Typst.toTypst(blocks)
}
</script>

<template>
  <View class="flex-1 bg-background">
    <Editor :content="content" @change="changed" @ready="changed" />
    <Text testID="source" class="h-40 p-2 font-mono text-xs text-muted-foreground">{{ shown }}</Text>
  </View>
</template>
