<script setup lang="ts">
// What Mycel has to say about the open file on disk, under the header: changed
// by another program (load theirs or keep mine), deleted or moved, or a
// failure, each with what to do about it.
import { Text, View } from "nsh"
import { computed } from "vue"
import Button from "../ui/Button.vue"
import Icon from "../ui/Icon.vue"
import { nameOf } from "../workspace/tree"
import type { NoticeSource } from "./document"

const props = defineProps<{ doc: NoticeSource }>()

const d = props.doc
const { title, path, notice } = d

/** The notice's kind, `undefined` without one. */
const kind = computed(() => notice.value?.kind)

/** The opened file's name (`notes.mycel`): a .mycel file's title is its own. */
const fileName = computed(() => (path.value ? nameOf(path.value) : title.value))

/** What the notice says. */
const message = computed(() => {
  const n = notice.value
  switch (n?.kind) {
    case "changed":
      return `${fileName.value} was changed by another program${n.saving ? ", so it wasn't saved" : ""}.`
    case "missing":
      return `${fileName.value} was deleted or moved. Saving writes it again.`
    case "error":
      return n.message
    default:
      return ""
  }
})
</script>

<template>
  <View
    v-if="notice"
    testID="notice"
    role="alert"
    class="flex-row items-center gap-3 border-b border-border bg-muted px-3 py-2"
  >
    <Icon name="warning" :tone="kind === 'error' ? 'destructive' : 'warn'" />
    <Text :class="['flex-1 text-sm', kind === 'error' ? 'text-destructive' : 'text-foreground']">{{ message }}</Text>
    <template v-if="kind === 'changed'">
      <Button label="Load theirs" variant="outline" size="sm" @press="() => d.reload()" />
      <Button label="Keep mine" variant="outline" size="sm" @press="() => d.save(true)" />
    </template>
    <Button v-else label="OK" variant="outline" size="sm" @press="() => d.dismiss()" />
  </View>
</template>
