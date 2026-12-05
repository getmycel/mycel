<script setup lang="ts">
// The workspace's pages and folders as a tree, in the sidebar: a row per
// item, indented by its depth. A folder (or a page with pages inside)
// opens and closes; pressing a page opens it.
import { Text, View } from "nsh"
import { Button } from "nsh/base"
import type { PageInfo } from "mycel-native"
import { computed, ref } from "vue"
import type { PagesState } from "./pages"

const props = defineProps<{ pages: PagesState; selected: string | null }>()
const emit = defineEmits<{ open: [id: string] }>()

const { list, error } = props.pages
/** Items closed by the user; everything starts open. */
const closed = ref(new Set<string>())

/** Indents by depth (a class each: Tailwind classes are static). */
const INDENT = ["pl-2", "pl-6", "pl-10", "pl-14", "pl-18", "pl-22", "pl-26"]

interface Row {
  item: PageInfo
  depth: number
  hasChildren: boolean
}

const rows = computed(() => {
  const children = new Map<string | null, PageInfo[]>()
  const ids = new Set(list.value.map((p) => p.id))
  for (const item of list.value) {
    // An item whose container is gone shows at the top.
    const parent = item.parentId && ids.has(item.parentId) ? item.parentId : null
    children.set(parent, [...(children.get(parent) ?? []), item])
  }
  const out: Row[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const item of children.get(parent) ?? []) {
      const hasChildren = (children.get(item.id)?.length ?? 0) > 0
      out.push({ item, depth, hasChildren })
      if (hasChildren && !closed.value.has(item.id)) walk(item.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
})

function toggle(id: string) {
  const next = new Set(closed.value)
  if (!next.delete(id)) next.add(id)
  closed.value = next
}

function press(row: Row) {
  if (row.item.kind === "folder") toggle(row.item.id)
  else emit("open", row.item.id)
}
</script>

<template>
  <View class="w-60 border-r border-sidebar-border bg-sidebar">
    <Text class="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase text-muted-foreground">Pages</Text>
    <Text v-if="error" class="px-4 py-2 text-xs text-destructive">{{ error }}</Text>
    <Text v-else-if="!rows.length" class="px-4 py-2 text-sm text-muted-foreground">No pages yet.</Text>
    <View class="gap-px px-2">
      <View
        v-for="row in rows"
        :class="[
          'min-h-7 flex-row items-center rounded-md py-1 pr-2',
          INDENT[Math.min(row.depth, INDENT.length - 1)],
          row.item.id === selected ? 'bg-sidebar-accent' : 'hover:bg-foreground/6',
        ]"
      >
        <Button class="w-5 items-center" :disabled="!row.hasChildren" @press="() => toggle(row.item.id)">
          <Text class="text-[11px] text-muted-foreground">{{ row.hasChildren ? (closed.has(row.item.id) ? "▸" : "▾") : "" }}</Text>
        </Button>
        <Button :testID="`page:${row.item.title}`" class="flex-1 flex-row items-center gap-1.5" @press="() => press(row)">
          <Text class="text-[13px] text-muted-foreground">{{ row.item.kind === "folder" ? "▤" : "▢" }}</Text>
          <Text
            :class="['flex-1 text-[13px]', row.item.id === selected ? 'text-sidebar-accent-foreground font-medium' : 'text-sidebar-foreground']"
          >{{ row.item.title || "Untitled" }}</Text>
        </Button>
      </View>
    </View>
  </View>
</template>
