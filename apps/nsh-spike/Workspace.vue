<script setup lang="ts">
// One document: its file bar, the block editor, and the live preview beside it.
import { View } from "nsh"
import Editor from "./src/editor/Editor.vue"
import { ENGINE, useDocument } from "./src/files/document"
import FileBar from "./src/files/FileBar.vue"
import Preview from "./Preview.vue"

const doc = useDocument()
</script>

<template>
  <View class="flex-1 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] bg-background">
    <FileBar :doc="doc" />
    <View class="flex-1 flex-row">
      <!-- A new editor for each document opened, so undo stays within it. -->
      <Editor
        v-for="generation in [doc.generation.value]"
        :key="generation"
        :source="doc.source.value"
        @change="(s) => (doc.source.value = s)"
      />
      <View class="w-px bg-border" />
      <Preview :source="doc.source.value" :engine="ENGINE" />
    </View>
  </View>
</template>
