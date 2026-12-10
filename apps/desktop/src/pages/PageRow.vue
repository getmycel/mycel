<script setup lang="ts">
// One row of the page tree: a page or folder, its disclosure, its ⋯ menu and
// the same menu on a right-click (Shift+F10 or the Menu key on the focused
// row). Pressing a page opens it (Ctrl or ⌘ with it: to the side), pressing a
// folder opens or closes it. Rename edits the title where it sits.
import { View } from "nsh"
import { computed, ref } from "vue"
import ActionMenu from "../ui/ActionMenu.vue"
import ContextMenu from "../ui/ContextMenu.vue"
import InlineInput from "../ui/InlineInput.vue"
import NavRow from "../ui/NavRow.vue"
import { rowMenu, type RowAction } from "../workspace/menus"
import type { WorkspaceStore } from "../workspace/store"
import type { TreeRow } from "../workspace/tree"

const props = defineProps<{
  store: WorkspaceStore
  row: TreeRow
  /** The page the window shows. */
  selected: boolean
  /** A drag would drop into this row. */
  dropInside?: boolean
  /** This row is being dragged. */
  dragging?: boolean
}>()
const emit = defineEmits<{ open: [id: string, side: boolean] }>()

const page = computed(() => props.row.page)
const title = computed(() => page.value.title || "Untitled")
const isFolder = computed(() => page.value.kind === "folder")
const items = computed(() => rowMenu(props.store.pages.value, page.value))
const renaming = computed(() => props.store.renaming.value === page.value.id)
const draft = ref("")
let finished = false

function startRename() {
  draft.value = page.value.title
  finished = false
  props.store.renaming.value = page.value.id
}

function finishRename(commit: boolean) {
  // Enter commits, and the field's blur as it goes would commit again.
  if (finished) return
  finished = true
  props.store.renaming.value = null
  // An empty name lets a page's title follow its first heading again.
  if (commit && draft.value.trim() !== page.value.title) void props.store.rename(page.value.id, draft.value)
}

function onSelect(id: string) {
  const action = id as RowAction
  const store = props.store
  if (action === "page" || action === "folder") void store.addNode(page.value.id, action)
  else if (action === "rename") startRename()
  else if (action === "side") emit("open", page.value.id, true)
  else if (action === "star") void store.star(page.value.id, !page.value.starred)
  else if (action === "remove") void store.remove(page.value.id)
  else if (action === "up" || action === "down" || action === "out") void store.moveStep(page.value.id, action)
}

function press(side: boolean) {
  if (isFolder.value) return props.store.toggle(page.value.id)
  // Ctrl or ⌘ opens the page beside this one, as "Open to the side".
  if (side) return emit("open", page.value.id, true)
  // Pressing the open page again opens or closes what is inside it.
  if (props.selected && props.row.hasChildren) return props.store.toggle(page.value.id)
  emit("open", page.value.id, false)
}
</script>

<template>
  <ContextMenu :items="items" @select="onSelect">
    <View v-if="renaming" class="mx-1 h-7 flex-row items-center pr-1" :style="{ paddingLeft: 2 + props.row.depth * 14 }">
      <View class="size-6" />
      <InlineInput v-model="draft" :label="`Rename ${title}`" testID="rename" @commit="finishRename(true)" @cancel="finishRename(false)" />
    </View>
    <NavRow
      v-else
      :testID="`page:${title}`"
      :label="title"
      :icon="isFolder ? 'folder' : 'page'"
      :depth="props.row.depth"
      :disclosure="props.row.hasChildren ? (props.row.expanded ? 'open' : 'closed') : 'none'"
      :disclosureLabel="`${props.row.expanded ? 'Collapse' : 'Expand'} ${title}`"
      :current="props.selected"
      :dropInside="props.dropInside"
      :dragging="props.dragging"
      @press="press"
      @toggle="props.store.toggle(page.id)"
    >
      <template #end>
        <ActionMenu
          :testID="`page-actions:${title}`"
          :label="`Actions for ${title}`"
          :items="items"
          size="sm"
          triggerClass="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          @select="onSelect"
        />
      </template>
    </NavRow>
  </ContextMenu>
</template>
