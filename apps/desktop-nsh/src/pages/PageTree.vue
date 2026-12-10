<script setup lang="ts">
// The workspace's pages and folders as a tree: a row each (`PageRow`),
// indented by depth, folders opening and closing. A mouse or pen drag moves a
// row: a marker shows the spot (a line before or after a row, an outline
// around the row it would go into), nothing changes until release, Escape
// cancels, and the sidebar scrolls near its edges (`dragMove`). Touch doesn't
// drag: it has the row menu's Move commands.
//
// Rows are `ROW_HEIGHT` tall, so a pointer position is a row by arithmetic
// (`spotAt`), measured from the tree's own top as laid out (scrolling counted).
import { Text, View, PanResponder, keymap, type ViewRef } from "nsh"
import { computed, onUnmounted, ref } from "vue"
import { ROW_HEIGHT, spotAt, type Spot } from "../workspace/tree"
import type { WorkspaceStore } from "../workspace/store"
import PageRow from "./PageRow.vue"

const props = defineProps<{ store: WorkspaceStore; selected: string | null }>()
const emit = defineEmits<{
  open: [id: string, side: boolean]
  /** The pointer's position on screen while dragging (for the sidebar to scroll). */
  dragMove: [pageY: number]
  dragEnd: []
}>()

const rows = computed(() => props.store.rows.value)
/** Why the pages or the workspaces couldn't be read, said in place of the empty state. */
const readError = computed(() => props.store.readError.value)
const tree = ref<ViewRef>()
/** The page being dragged, while a drag is on. */
const dragging = ref<string | null>(null)
const spot = ref<Spot | undefined>(undefined)
/** Where the tree's first row starts on screen (measured again as the pointer moves). */
let origin = 0
let lastY = 0
let stopEscape: (() => void) | undefined

const rowAt = (pageY: number): string | null => rows.value[Math.floor((pageY - origin) / ROW_HEIGHT)]?.page.id ?? null

function update(pageY: number) {
  const moving = dragging.value
  if (moving === null) return
  spot.value = spotAt(props.store.pages.value, rows.value, moving, pageY - origin, ROW_HEIGHT)
}

function track(pageY: number) {
  lastY = pageY
  update(pageY)
  emit("dragMove", pageY)
  // The tree may have scrolled since: measure again.
  void tree.value?.measure().then((m) => {
    if (!m || dragging.value === null) return
    origin = m.pagePosition.y
    update(lastY)
  })
}

function end(drop: boolean) {
  const moving = dragging.value
  const at = spot.value
  stopEscape?.()
  stopEscape = undefined
  dragging.value = null
  spot.value = undefined
  emit("dragEnd")
  if (drop && moving !== null && at) void props.store.drop(moving, at)
}

const responder = PanResponder.create({
  onStartShouldSetPanResponder: () => {
    void tree.value?.measure().then((m) => {
      if (m) origin = m.pagePosition.y
    })
    return false
  },
  // A few points of movement turn a press into a drag; touch scrolls instead.
  onMoveShouldSetPanResponderCapture: (e, g) =>
    e.pointerType !== "touch" && dragging.value === null && Math.hypot(g.dx, g.dy) > 5 && rowAt(g.y0) !== null,
  onPanResponderGrant: (_e, g) => {
    dragging.value = rowAt(g.y0)
    stopEscape = keymap.bind("escape", () => end(false))
    track(g.moveY)
  },
  onPanResponderMove: (_e, g) => track(g.moveY),
  onPanResponderRelease: () => end(true),
  onPanResponderTerminate: () => end(false),
  onPanResponderTerminationRequest: () => false,
})
onUnmounted(() => stopEscape?.())

const insideId = computed(() => {
  const at = spot.value
  return at && at.where === "inside" ? at.target : null
})
/** The marker line's distance from the tree's top; `null` when the spot is no line. */
const lineTop = computed<number | null>(() => {
  const at = spot.value
  if (!at || at.where === "inside") return null
  if (at.target === null) return 0
  const index = rows.value.findIndex((r) => r.page.id === at.target)
  return index < 0 ? null : (index + (at.where === "after" ? 1 : 0)) * ROW_HEIGHT
})
</script>

<template>
  <View>
    <!-- A failed read is said here, as main's tree says "Couldn't read the folder": not "No pages yet." -->
    <Text v-if="readError" testID="tree-error" role="alert" class="px-3 py-1 text-sm text-destructive">{{ readError }}</Text>
    <Text v-else-if="!rows.length" class="px-3 py-1 text-sm text-muted-foreground">No pages yet.</Text>
    <View ref="tree" testID="page-tree" class="relative" v-bind="responder.panHandlers">
      <PageRow
        v-for="row in rows"
        :key="row.page.id"
        :store="props.store"
        :row="row"
        :selected="row.page.id === props.selected"
        :dropInside="row.page.id === insideId"
        :dragging="row.page.id === dragging"
        @open="(id, side) => emit('open', id, side)"
      />
      <View
        v-if="lineTop !== null"
        testID="drop-line"
        :class="'absolute left-2 right-2 h-0.5 rounded-full bg-primary'"
        :style="{ top: (lineTop ?? 0) - 1 }"
      />
    </View>
  </View>
</template>
