<script setup lang="ts">
// A document with a labelled heading and a reference to it, the block editor
// on a page, the Add a source dialog, and under it the Typst the document
// writes (which the tests read).
import { Text, View } from "nsh"
import { Typst } from "mycel-native"
import { computed, ref } from "vue"
import Editor from "../../Editor.vue"
import SourceDialog from "../SourceDialog.vue"

const START = "= Introduction <intro>\n\nSee @intro here\n"
const content = Typst.toBlocks(START)
const source = ref(START)
const shown = computed(() => `source:\n${source.value}`)

function changed(blocks: string) {
  source.value = Typst.toTypst(blocks)
}
</script>

<template>
  <View class="flex-1 bg-background">
    <Editor :content="content" pageId="p1" @change="changed" @ready="changed" />
    <Text testID="source" class="h-40 p-2 font-mono text-xs text-muted-foreground">{{ shown }}</Text>
    <SourceDialog />
  </View>
</template>
