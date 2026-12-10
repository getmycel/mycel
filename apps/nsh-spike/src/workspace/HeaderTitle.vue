<script setup lang="ts">
// The header's title for the page the window shows (main's `AppHeader.vue`):
// the pages and folders it is in, a page among them opening when pressed; its
// title, or "Untitled"; the star beside it for a workspace page; and for an
// open file's page the file's badge: its name, which renames the file in place
// when pressed (the stem edited, the extension kept), its folder, a dot while
// it has unsaved changes, and its path in the tooltip.
import { Text, View } from "nsh"
import { computed, ref } from "vue"
import { notify } from "../dialogs/toasts"
import { ancestorsOf } from "../native/workspace"
import { isEnabled, run, shortcutLabel } from "../shell/commands"
import Button from "../ui/Button.vue"
import Icon from "../ui/Icon.vue"
import IconButton from "../ui/IconButton.vue"
import InlineInput from "../ui/InlineInput.vue"
import Tooltip from "../ui/Tooltip.vue"
import { fileNameParts, fileNameProblem, folderOf } from "./fileName"
import type { WorkspaceStore } from "./store"
import { nameOf } from "./tree"

const props = defineProps<{
  store: WorkspaceStore
  /** The page the window shows. */
  pageId: string
  /** Whether page `id` has edits its file doesn't have yet. */
  dirty: (id: string) => boolean
}>()
const emit = defineEmits<{ open: [id: string] }>()

const page = computed(() => props.store.get(props.pageId))
const title = computed(() => page.value?.title || "Untitled")
const crumbs = computed(() => ancestorsOf(props.store.pages.value, props.pageId))
const starred = computed(() => page.value?.starred === true)
/** The file an open file's page stands for, `null` for a workspace page. */
const path = computed(() => page.value?.file ?? null)
const name = computed(() => nameOf(path.value))
const folder = computed(() => (path.value ? folderOf(path.value) : ""))
const unsaved = computed(() => path.value !== null && props.dirty(props.pageId))
const badgeTip = computed(() => (unsaved.value ? `${path.value} (unsaved changes, ${shortcutLabel("save")} saves)` : (path.value ?? "")))

/** The file's name being edited: its stem, the extension staying. */
const renaming = ref(false)
const draft = ref("")
const parts = computed(() => fileNameParts(name.value))
const problem = computed(() => (renaming.value ? fileNameProblem(draft.value.trim()) : ""))

function startRename() {
  draft.value = parts.value.stem
  renaming.value = true
}

async function finishRename(commit: boolean) {
  // Enter commits, and the field's blur as it goes would commit again.
  if (!renaming.value) return
  renaming.value = false
  const stem = draft.value.trim()
  if (!commit || stem === parts.value.stem || fileNameProblem(stem)) return
  const next = `${stem}${parts.value.extension}`
  if (await props.store.renameFile(props.pageId, next)) notify(`Renamed to ${next}`)
  // A refusal is said by the store, in the sidebar's status.
  else if (props.store.message.value) notify(props.store.message.value, true)
}
</script>

<template>
  <View testID="header-title" class="min-w-0 flex-1 flex-row items-center gap-1" role="navigation" accessibilityLabel="Breadcrumbs">
    <View v-for="crumb in crumbs" :key="crumb.id" class="min-w-0 shrink flex-row items-center gap-1">
      <Button
        v-if="crumb.kind === 'page'"
        :testID="`crumb:${crumb.id}`"
        :label="crumb.title || 'Untitled'"
        variant="ghost"
        size="sm"
        @press="() => emit('open', crumb.id)"
      />
      <Text v-else :testID="`crumb:${crumb.id}`" class="min-w-0 line-clamp-1 px-1 text-sm text-muted-foreground">{{ crumb.title }}</Text>
      <Icon name="chevron" size="sm" tone="muted-foreground" />
    </View>
    <Text testID="title" class="min-w-0 shrink line-clamp-1 px-1 text-sm font-semibold text-foreground" :accessibilityState="{ current: 'page' }">{{ title }}</Text>
    <IconButton
      v-if="!path"
      testID="star"
      size="sm"
      :icon="starred ? 'star-filled' : 'star'"
      :label="starred ? 'Remove from starred' : 'Add to starred'"
      :selected="starred"
      :disabled="!isEnabled('star')"
      @press="() => run('star')"
    />
    <View v-else testID="file-badge" class="h-7 min-w-0 shrink flex-row items-center gap-1 rounded-full border border-border pl-2 pr-1">
      <template #tooltip><Tooltip :text="badgeTip" /></template>
      <Icon name="file" size="sm" tone="muted-foreground" />
      <View v-if="renaming" class="min-w-0 flex-row items-center gap-1">
        <InlineInput v-model="draft" :label="`Rename ${name}`" testID="rename-open-file" @commit="() => void finishRename(true)" @cancel="() => void finishRename(false)" />
        <Text class="text-xs text-foreground">{{ parts.extension }}</Text>
        <Text v-if="problem" testID="file-name-problem" class="text-xs text-destructive">{{ problem }}</Text>
      </View>
      <Button v-else testID="file-name" :label="name" variant="ghost" size="sm" tooltip="Rename the file" @press="startRename" />
      <Text v-if="folder" testID="file-folder" class="min-w-0 shrink line-clamp-1 text-xs text-muted-foreground">— {{ folder }}</Text>
      <View v-if="unsaved" testID="file-dirty" accessibilityLabel="Unsaved changes" class="pr-1">
        <Icon name="dot" size="sm" tone="primary" />
      </View>
    </View>
  </View>
</template>
