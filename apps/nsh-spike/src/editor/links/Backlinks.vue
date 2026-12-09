<script setup lang="ts">
// "Linked from N pages": the pages whose content links to this one, under the
// document. Nothing when none do. Pressing one opens it.
// (`apps/web/src/components/editor/PageBacklinks.vue`.)
import { Text, View } from "nsh"
import { computed } from "vue"
import ListRow from "../../ui/ListRow.vue"
import { backlinksTitle, createBacklinks } from "./backlinks"
import { openLinkedPage } from "./pages"

const props = defineProps<{ pageId: string | null }>()
const backlinks = createBacklinks(() => props.pageId)
const pages = computed(() => backlinks.pages.value)
</script>

<template>
  <View v-if="pages.length" testID="backlinks" class="gap-1 border-t border-border px-4 py-3">
    <Text role="header" class="text-xs font-semibold text-muted-foreground uppercase">{{ backlinksTitle(pages.length) }}</Text>
    <ListRow v-for="page in pages" :key="page.id" :testID="`backlink:${page.id}`" :label="page.title || 'Untitled'" @press="() => openLinkedPage(page.id)" />
  </View>
</template>
