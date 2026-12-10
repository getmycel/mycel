<script setup lang="ts">
// The block editor beside the real engine's preview, on a page whose Typst
// numbers and colours its headings: for
// `looks.test.tsx`, what the editor shows of the last compile (heading looks,
// problems on blocks, rendered blocks).
import { Text } from "nsh"
import { Typst } from "mycel-native"
import { ref } from "vue"
import Editor from "../Editor.vue"
import { setEditorLook } from "../editorLook"
import Button from "../../ui/Button.vue"
import { showPage, startPanes } from "../../pane/panes"
import { startPanePrefs } from "../../pane/prefs"
import AppShell from "../../shell/AppShell.vue"
import PreviewPane from "../../preview/PreviewPane.vue"

const START = [
  '#set heading(numbering: "1.1")',
  '#show heading: set text(font: "DejaVu Sans Mono", fill: rgb("#1f4e9c"))',
  "= Introduction",
  "Some text.",
  "== Background",
  "More text.",
  "",
].join("\n\n")

const first = Typst.toBlocks(START)
/** The Typst the editor's blocks write, as the pages lane gives the preview. */
const source = ref(Typst.toTypst(first))
const write = (next: string) => (source.value = Typst.toTypst(next))

void startPanePrefs()
void startPanes().then(() => showPage("a", "page-1"))
</script>

<template>
  <AppShell sidebarTitle="Pages" :blank="(pane) => pane.key !== 'a'">
    <template #sidebar>
      <Button testID="fx-own-look" label="Mycel's own look" size="sm" @press="setEditorLook('mycel')" />
      <Text testID="fx-source" class="px-4 text-xs text-foreground">{{ source }}</Text>
    </template>
    <template #editor="{ pane }">
      <Editor v-if="pane.key === 'a'" :pane="pane.key" :content="first" @change="write" />
    </template>
    <template #preview="{ pane }">
      <PreviewPane v-if="pane.key === 'a'" :pane="pane" :source="source" :engine="1" />
    </template>
  </AppShell>
</template>
