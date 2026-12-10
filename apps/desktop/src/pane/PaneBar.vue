<script setup lang="ts">
// The start of a pane's editor strip while two panes show: the page's title
// (pressing it puts the focus in the editor) and Close. Alone, a pane has no
// header: the window's own title is the page's.
import { Text, View } from "nsh"
import { editorBridge } from "./editor-bridge"
import { closePane } from "./panes"
import { focusPane, type PaneContext } from "../shell/layout"
import IconButton from "../ui/IconButton.vue"

const props = defineProps<{ pane: PaneContext; title: string }>()

function focusEditor() {
  focusPane(props.pane.key)
  editorBridge(props.pane.key)?.focus()
}
</script>

<template>
  <View v-if="props.pane.split" testID="pane-bar" class="min-w-0 flex-1 flex-row items-center gap-1">
    <View :testID="`pane-title:${props.pane.key}`" role="button" focusable class="min-w-0 flex-1" @press="focusEditor">
      <Text class="line-clamp-1 text-xs font-medium text-foreground">{{ props.title }}</Text>
    </View>
    <IconButton :testID="`pane-close:${props.pane.key}`" icon="close" size="sm" :label="`Close ${props.title}`" @press="() => closePane(props.pane.key)" />
  </View>
</template>
