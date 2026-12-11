<script setup lang="ts">
// A document with a template header, the block editor on it, and under it the
// Typst the document writes (which the tests read).
import { Text, View } from "nsh"
import { Typst } from "mycel-native"
import { computed, ref } from "vue"
import Editor from "../../Editor.vue"

const START = `#import "@preview/charged-ieee:0.1.4": ieee
#set document(title: [A paper], author: "T. Tungsten")
#set text(size: 9pt)
#show: ieee.with(
  title: [A paper],
  abstract: [Short *abstract*.],
  date: "2026",
)

#title()

= Intro

Hello
`
const content = Typst.toBlocks(START)
const source = ref(START)
const shown = computed(() => `source:\n${source.value}`)

function changed(blocks: string) {
  source.value = Typst.toTypst(blocks)
}
</script>

<template>
  <View class="flex-1 bg-background">
    <Editor :content="content" ownsOptions @change="changed" @ready="changed" />
    <Text testID="source" class="h-40 p-2 font-mono text-xs text-muted-foreground">{{ shown }}</Text>
  </View>
</template>
