<script setup lang="ts">
// What fills the shell's sidebar: the space switcher, then what the shown space
// holds (the page tree with New page, New folder, Starred and Recent; the open
// files; or a local folder's documents), and at the bottom the "Mycel" menu
// and the workspace's settings cog, as main's footer. What the store says
// comes as a toast (main's `notify`), not a line here.
import { Text, View, type ScrollRef, type ViewProps } from "nsh"
import { Scroll } from "nsh"
import { computed, onUnmounted, ref, watch } from "vue"
import PageTree from "../pages/PageTree.vue"
import ActionMenu from "../ui/ActionMenu.vue"
import ContextMenu from "../ui/ContextMenu.vue"
import IconButton from "../ui/IconButton.vue"
import NavRow from "../ui/NavRow.vue"
import type { MenuEntry } from "../ui/types"
import { COMMANDS, isRegistered, isEnabled, run, shortcutOf, type CommandId } from "../shell/commands"
import FolderProjects from "./FolderProjects.vue"
import { shortcutMenu } from "./menus"
import OpenFiles from "./OpenFiles.vue"
import SpaceSwitcher from "./SpaceSwitcher.vue"
import { IMPORT_KINDS, entryOf, pathsOfUris } from "./importFiles"
import type { WorkspaceStore } from "./store"
import { containersOf } from "./tree"
import { WASH } from "../ui/motion"
import JoinWorkspaceDialog from "./JoinWorkspaceDialog.vue"
import WorkspaceDialog from "./WorkspaceDialog.vue"
import type { PageMeta } from "../native/workspace"
import { appVersion } from "../native/app"

const props = defineProps<{
  store: WorkspaceStore
  /** The page the window shows. */
  selected: string | null
  /** Whether open file page `id` has unsaved changes. */
  dirty: (id: string) => boolean
}>()
const emit = defineEmits<{ open: [id: string, side: boolean] }>()

const store = props.store
const space = computed(() => store.space.value)

// Reveal the open page: open every folder that contains it (main's `Sidebar.vue`). It runs when
// the chain of containers changes (another page shown, the index read, the page moved), never
// for a folder the user closes around the page they are on.
const containers = computed(() => (props.selected === null ? "" : containersOf(store.pages.value, props.selected).join("/")))
watch(
  containers,
  () => {
    if (props.selected !== null) store.reveal(props.selected)
  },
  { immediate: true },
)

// ---- The "Mycel" menu ---------------------------------------------------------

const APP_COMMANDS: readonly CommandId[] = ["library", "settings", "shortcuts", "show-menu-bar", "about"]
/** The menu button's name and tooltip carry the version, as main's footer tooltip (`SidebarFooter.vue`). */
const version = appVersion()
const appLabel = `Mycel ${version.version ?? "development"}${version.build !== null ? ` (${version.build})` : ""}`
const appItems = computed<MenuEntry[]>(() =>
  APP_COMMANDS.filter((id) => isRegistered(id)).map((id) => ({
    id,
    label: (COMMANDS[id] as { label: string; menuLabel?: string }).menuLabel ?? COMMANDS[id].label,
    shortcut: shortcutOf(id),
    disabled: !isEnabled(id),
  })),
)

// ---- Import: the menu, and files dropped on the sidebar --------------------------

/** Main's Import menu (`Sidebar.vue`): each kind offers its own files; a folder brings what its document uses. */
const IMPORT_ITEMS: readonly MenuEntry[] = [
  { id: "typst", label: `${IMPORT_KINDS.typst.label}…` },
  { id: "word", label: "Word document (.docx)…" },
  { id: "markdown", label: "Markdown…" },
  { id: "folder", label: "Folder…" },
]
function importKind(id: string) {
  if (id === "folder") void store.importFolder()
  else if (id === "typst" || id === "word" || id === "markdown") void store.importPicked(id)
}

/** What a view hears when files are dropped on it (`onFileDrop`). */
type FileDropEvent = Parameters<NonNullable<ViewProps["onFileDrop"]>>[0]

/** Files are dragged over the sidebar: it is outlined, as a drop imports them. */
const fileDrag = ref(false)
async function dropped(event: FileDropEvent) {
  fileDrag.value = false
  // The web hands over the files themselves; desktops their `file:` URLs, which Rust reads.
  const read = event.files.filter((f) => f.status === "read" && f.file)
  if (read.length) {
    const entries = await Promise.all(read.map(async (f) => entryOf(f.name, new Uint8Array(await f.file!.arrayBuffer()))))
    void store.importEntries(entries)
  } else void store.importDropped(pathsOfUris(event.uris))
}
const frame = computed(() => `flex-1 ${WASH} ${fileDrag.value ? "bg-primary/8 ring-2 ring-ring" : ""}`)

// ---- Starred and Recent rows --------------------------------------------------

function shortcut(page: PageMeta, action: string) {
  if (action === "open") emit("open", page.id, false)
  else if (action === "side") emit("open", page.id, true)
  else if (action === "star") void store.star(page.id, !page.starred)
}

// ---- Scrolling while a drag is near the edge ----------------------------------

const scroller = ref<ScrollRef>()
let offset = 0
const scrolled = (e: { offset: { y: number } }) => {
  offset = e.offset.y
}
let edgeY: number | null = null
let top = 0
let height = 0
let timer: ReturnType<typeof setTimeout> | undefined

function tick() {
  timer = undefined
  if (edgeY === null) return
  const zone = Math.min(48, height / 3)
  const speed = edgeY < top + zone ? -(top + zone - edgeY) : edgeY > top + height - zone ? edgeY - (top + height - zone) : 0
  if (speed !== 0) {
    offset = Math.max(0, offset + Math.max(-20, Math.min(20, speed / 3)))
    scroller.value?.scrollTo({ y: offset, animated: false })
  }
  timer = setTimeout(tick, 16)
}

function dragMove(pageY: number) {
  const first = edgeY === null
  edgeY = pageY
  if (first) {
    void scroller.value?.measure().then((m) => {
      if (!m) return
      top = m.pagePosition.y
      height = m.bounds.size.height
    })
  }
  if (timer === undefined) timer = setTimeout(tick, 16)
}

function dragEnd() {
  edgeY = null
  clearTimeout(timer)
  timer = undefined
}
onUnmounted(dragEnd)
</script>

<template>
  <!-- Dropping files or folders anywhere on the sidebar imports them as a page (main's `SidebarPanel.vue`). -->
  <View
    testID="sidebar-drop"
    :class="frame"
    @fileDragEnter="() => (fileDrag = true)"
    @fileDragLeave="() => (fileDrag = false)"
    @fileDrop="(e) => void dropped(e)"
  >
    <View class="px-2 pb-1 pt-1">
      <SpaceSwitcher :store="store" />
    </View>

    <Scroll ref="scroller" class="flex-1" @scroll="scrolled">
      <OpenFiles v-if="space === 'files'" :store="store" :selected="props.selected" :dirty="props.dirty" @open="(id, side) => emit('open', id, side)" />
      <FolderProjects
        v-else-if="store.folder.value !== null"
        :store="store"
        :selectedFile="store.get(props.selected ?? '')?.file ?? null"
        @open="(project, side) => store.openProject(project, side)"
      />
      <View v-else class="gap-3 pb-3">
        <View class="gap-px">
          <NavRow testID="new-page" label="New page" icon="plus" @press="store.addNode(null, 'page')" />
          <NavRow testID="new-folder" label="New folder" icon="folder" @press="store.addNode(null, 'folder')" />
          <ActionMenu testID="import" label="Import" text="Import…" icon="open" row :items="IMPORT_ITEMS" @select="importKind" />
        </View>

        <View v-if="store.starred.value.length" class="gap-px">
          <Text role="header" class="px-3 pb-0.5 text-xs font-semibold uppercase text-muted-foreground">Starred</Text>
          <ContextMenu v-for="p in store.starred.value" :key="p.id" :items="shortcutMenu(p)" @select="(action) => shortcut(p, action)">
            <NavRow :testID="`starred:${p.title}`" :label="p.title || 'Untitled'" :icon="p.kind === 'folder' ? 'folder' : 'page'" :current="p.id === props.selected" @press="(side) => emit('open', p.id, side)" />
          </ContextMenu>
        </View>

        <View v-if="store.recent.value.length" class="gap-px">
          <Text role="header" class="px-3 pb-0.5 text-xs font-semibold uppercase text-muted-foreground">Recent</Text>
          <ContextMenu v-for="p in store.recent.value" :key="p.id" :items="shortcutMenu(p)" @select="(action) => shortcut(p, action)">
            <NavRow :testID="`recent:${p.title}`" :label="p.title || 'Untitled'" icon="page" :current="p.id === props.selected" @press="(side) => emit('open', p.id, side)" />
          </ContextMenu>
        </View>

        <View class="gap-px">
          <Text role="header" testID="pages-heading" class="px-3 pb-0.5 text-xs font-semibold uppercase text-muted-foreground">Pages</Text>
          <PageTree :store="store" :selected="props.selected" @open="(id, side) => emit('open', id, side)" @dragMove="dragMove" @dragEnd="dragEnd" />
        </View>
      </View>
    </Scroll>

    <View class="min-h-11 flex-row items-center gap-1 border-t border-border px-2 py-1">
      <ActionMenu v-if="appItems.length" testID="mycel-menu" :label="appLabel" text="Mycel" icon="workspace" :items="appItems" @select="(id) => run(id as CommandId)" />
      <View class="flex-1" />
      <IconButton v-if="store.entry.value" testID="workspace-settings" icon="settings" label="Workspace settings" @press="() => (store.dialog.value = { kind: 'settings' })" />
    </View>

    <WorkspaceDialog :store="store" />
    <JoinWorkspaceDialog :store="store" />
  </View>
</template>
