<script setup lang="ts">
// A binary file of the page (main's `AssetFileView.vue`): an image as a
// preview, anything else by name and size, with Download, which saves a copy
// where the user picks.
import { Image, Scroll, Text, View } from "nsh"
import { computed, shallowRef, watch } from "vue"
import { notify } from "../dialogs/toasts"
import { IMAGE_FILE, imageDataUrl } from "../editor/images/pageImages"
import { saveBytesDialog } from "../native/files"
import { readPageFile } from "../native/workspace"
import Button from "../ui/Button.vue"
import { formatSize } from "./fileViews"

const props = defineProps<{ pageId: string; path: string }>()

/** The file's bytes; `undefined` while they load, `null` once it is gone from the page. */
const data = shallowRef<Uint8Array | null | undefined>(undefined)
const name = computed(() => props.path.split("/").pop() ?? props.path)
const isImage = computed(() => IMAGE_FILE.test(props.path))
const url = computed(() => (data.value && isImage.value ? imageDataUrl(props.path, data.value) : undefined))
/** The picture's size in pixels, once drawn: it shows at that size, narrower when the pane is. */
const natural = shallowRef<{ width: number; height: number } | null>(null)
const pictureStyle = computed(() =>
  natural.value && natural.value.height > 0
    ? { width: natural.value.width, aspectRatio: natural.value.width / natural.value.height }
    : { width: 1, height: 1 },
)

watch(
  () => [props.pageId, props.path] as const,
  async ([id, path]) => {
    data.value = undefined
    natural.value = null
    const read = await readPageFile(id, path).catch(() => null)
    // The pane may have moved on to another file while this one loaded.
    if (id === props.pageId && path === props.path) data.value = read
  },
  { immediate: true },
)

async function download() {
  if (!data.value) return
  try {
    const saved = await saveBytesDialog(name.value, data.value)
    if (saved) notify(`Saved ${saved}`)
  } catch (error) {
    notify(`Couldn't save ${name.value}: ${error instanceof Error ? error.message : String(error)}`, true)
  }
}
</script>

<template>
  <View testID="asset-file" class="flex-1 bg-background" role="group" accessibilityLabel="Asset file">
    <View class="h-10 flex-row items-center gap-2 border-b border-border ps-3 pe-2">
      <Text class="min-w-0 flex-1 line-clamp-1 font-mono text-sm font-semibold text-foreground">{{ props.path }}</Text>
      <Text v-if="data" testID="asset-size" class="text-xs text-muted-foreground">{{ formatSize(data?.byteLength ?? 0) }}</Text>
      <Button testID="asset-download" label="Download" variant="outline" size="sm" :disabled="!data" @press="() => void download()" />
    </View>
    <Scroll class="flex-1" contentClass="min-h-full items-center justify-center p-4">
      <Text v-if="data === null" class="text-sm text-muted-foreground">This file is no longer on the page.</Text>
      <Image v-else-if="url" testID="asset-preview" :src="url" :accessibilityLabel="name" class="max-w-full object-contain" @load="(e) => (natural = e.size)" :style="pictureStyle" />
      <Text v-else-if="isImage" class="text-sm text-muted-foreground">Loading…</Text>
      <Text v-else class="text-sm text-muted-foreground">No preview for this kind of file.</Text>
    </Scroll>
  </View>
</template>
