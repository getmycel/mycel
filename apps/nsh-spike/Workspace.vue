<script setup lang="ts">
// The window: the shell (`src/shell/`) filled with the document shown, a file
// or a workspace page. The header shows its title, its star and Save; the File
// menu and its shortcuts are the file commands; the sidebar is the workspace
// (`src/workspace/`: the page tree, the open files, local folders, workspaces);
// the first pane has the block editor and its live preview. Opening a file
// makes (or finds) the page linked to it and shows that; pressing a page shows
// it. The second pane has no page of its own yet.
import { Text, View } from "nsh"
import { Typst } from "mycel-native"
import { computed, onUnmounted, watch } from "vue"
import Editor from "./src/editor/Editor.vue"
import { setPageOpener } from "./src/editor/links/pages"
import { ENGINE, useDocument } from "./src/files/document"
import { useFileCommands } from "./src/files/fileCommands"
import { useOpenFromOutside } from "./src/files/outside"
import { openPath } from "./src/native/files"
import { notify } from "./src/dialogs/toasts"
import { nameOf } from "./src/workspace/tree"
import FileNotice from "./src/files/FileNotice.vue"
import FileTitle from "./src/files/FileTitle.vue"
import { PAGE_ENGINE, usePages } from "./src/pages/pages"
import AppShell from "./src/shell/AppShell.vue"
import DialogHost from "./src/dialogs/DialogHost.vue"
import { useExportTarget } from "./src/dialogs/exports"
import { palettePagesOf, usePaletteSource } from "./src/dialogs/palette"
import { useUnsavedGuard } from "./src/dialogs/unsaved"
import UpdateNotice from "./src/dialogs/UpdateNotice.vue"
import BlockedHostPrompt from "./src/library/BlockedHostPrompt.vue"
import MissingFontsNotice from "./src/library/MissingFontsNotice.vue"
import { COMMANDS, isEnabled, register, run, shortcutOf } from "./src/shell/commands"
import Button from "./src/ui/Button.vue"
import Chip from "./src/ui/Chip.vue"
import EmptyState from "./src/ui/EmptyState.vue"
import { editorBridge } from "./src/pane/editor-bridge"
import PaneBar from "./src/pane/PaneBar.vue"
import PaneRail from "./src/pane/PaneRail.vue"
import { usePaneCommands } from "./src/pane/paneCommands"
import { openToSide, pageIn, secondPaneEngine, startPanes } from "./src/pane/panes"
import { startPanePrefs } from "./src/pane/prefs"
import { relayEdit } from "./src/pane/sync"
import SourcePane from "./src/source/SourcePane.vue"
import { sourceModeOf } from "./src/source/sourceMode"
import SourceSwitch from "./src/source/SourceSwitch.vue"
import CompileStatus from "./src/preview/CompileStatus.vue"
import FollowToggle from "./src/preview/FollowToggle.vue"
import PreviewPane from "./src/preview/PreviewPane.vue"
import { setPreviewHooks } from "./src/preview/registry"
import ZoomBar from "./src/preview/ZoomBar.vue"
import IconButton from "./src/ui/IconButton.vue"
import { nativeBackend } from "./src/workspace/backend"
import { useWorkspaceCommands } from "./src/workspace/commands"
import { askClose, confirmDelete, confirmDeleteWorkspace } from "./src/workspace/confirm"
import { useLinkedFiles } from "./src/workspace/linked"
import { createWorkspaceStore } from "./src/workspace/store"
import WorkspaceSidebar from "./src/workspace/WorkspaceSidebar.vue"

const props = defineProps<{
  /** The workspace the sidebar shows (the app's own; a test gives one in memory). */
  backend?: typeof nativeBackend
}>()

const store = createWorkspaceStore(props.backend ?? nativeBackend, {
  // A page opens in the focused pane; "to the side" shows the second pane (it has no page of its own yet).
  open: (id, side) => showPage(id, side ?? false),
  removed: (ids) => {
    const shown = pages.page.value?.id
    if (shown === undefined || !ids.includes(shown)) return
    pages.close()
    // The pane shows the most recently edited page again, if there is one.
    const next = store.pages.value.filter((p) => !ids.includes(p.id) && p.kind === "page" && p.file === null).sort((a, b) => b.updatedAt - a.updatedAt)[0]
    if (next) void pages.open(next.id)
  },
  leaving: () => pages.close(),
  dirty: (id) => linked.dirty(id),
  askClose: (_id, name) => askClose(name),
  save: (id) => linked.save(id).then(() => undefined),
  confirmDelete,
  confirmDeleteWorkspace,
})
/** Shows page `id` in the focused pane (`side`: beside it; the second pane has no page of its own yet). */
const showPage = (id: string, side: boolean) => (side ? openToSide(id) : void pages.open(id))
const pages = usePages({ changed: () => void store.refresh() })
const linked = useLinkedFiles(pages, store)
const doc = useDocument({ claim: async (opened) => (await store.openFile(opened.path, false, true)) !== null })
const { page, readOnly } = pages
/** The open page's blocks (`v-if` narrowing doesn't reach its children). */
const blocks = computed(() => page.value?.blocks ?? "")
const shown = computed(() => (page.value ? store.get(page.value.id) : undefined))
const linkedFile = computed(() => shown.value?.file ?? null)

void store.start()
onUnmounted(() => store.dispose())

useFileCommands(doc)
// Files the file manager or a second launch hands the app: Rust opens them, then they become linked pages.
useOpenFromOutside(
  async (path) => {
    // Rust keys the file by its canonical path, which may differ from the one handed over.
    const opened = await openPath(path)
    await store.openFile(opened.path)
  },
  (path, error) => notify(`Couldn't open ${nameOf(path)}: ${error instanceof Error ? error.message : String(error)}`, true),
)
usePaneCommands({ pageOf: () => page.value?.id ?? null })
void startPanePrefs()
void startPanes()
setPreviewHooks({ openPage: (id) => void pages.open(id) })
// A link to a page in the editor (Ctrl/Cmd-click, the link bubble) opens it the same way.
setPageOpener((id) => showPage(id, false))

/** The engine pane `key` compiles in: the open document's or page's for the first, its own for the second. */
const engineOf = (key: string) => (key === "b" ? secondPaneEngine() : page.value ? PAGE_ENGINE : ENGINE)
/** Whether pane `key` shows the open page (the second does once the page is opened to the side). */
const showsPage = (key: string) => (key === "a" ? true : page.value !== null && pageIn("b") === page.value.id)

/** Both editors can take another pane's edits (`setBlocks`), so the second one may edit the page too. */
const mirrors = computed(() => !!editorBridge("a")?.setBlocks && !!editorBridge("b")?.setBlocks)
useWorkspaceCommands(store, () => page.value?.id ?? null)
// Save writes an open file's page to its file; without one, the document.
onUnmounted(
  register(
    "save",
    () => (page.value && linkedFile.value ? linked.save(page.value.id) : doc.save()),
    () => (page.value && linkedFile.value ? linked.dirty(page.value.id) : true),
  ),
)


// The dialogs lane's hooks: the palette lists the workspace's pages, closing asks about an
// unsaved file, and Export acts on what is shown (a page or the opened file).
usePaletteSource(() => palettePagesOf(store.pages.value), (id) => showPage(id, false))
useUnsavedGuard(() => (doc.dirty.value ? [doc.title.value] : []))
useExportTarget({
  engineId: () => (page.value ? PAGE_ENGINE : ENGINE),
  title: () => (page.value ? store.pages.value.find((p) => p.id === page.value?.id)?.title || "Untitled" : doc.title.value),
  source: () => (page.value ? pages.source.value : doc.source.value),
  from: () => (page.value ? null : doc.path.value),
  flush: () => pages.flush(),
})

// A file opened (or reloaded) as the standalone document is what shows.
watch(doc.generation, () => pages.close())

/** What the read-only notice says, `null` while the page takes edits. */
const notice = computed(() => {
  const reason = readOnly.value
  if (reason === null || reason === "checking") return null
  return `Read-only here: the editor would change this page (at ${reason}), so edits aren't written.`
})
const saveDisabled = computed(() => (page.value && linkedFile.value ? !linked.dirty(page.value.id) : !doc.dirty.value && doc.path.value !== null))
const starred = computed(() => shown.value?.starred === true)
/** Each pane's source mode (`src/source/`): its block editor says which document it shows. */
const sourceA = sourceModeOf("a")
const sourceB = sourceModeOf("b")
</script>
<template>
  <View class="flex-1 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] bg-background">
    <AppShell sidebarTitle="Pages" :blank="(pane) => !showsPage(pane.key)">
      <template #title><FileTitle :doc="doc" /></template>
      <template #actions>
        <IconButton
          v-if="page && !linkedFile"
          testID="star"
          :icon="starred ? 'star-filled' : 'star'"
          :label="starred ? 'Remove from starred' : 'Add to starred'"
          :selected="starred"
          :disabled="!isEnabled('star')"
          @press="() => run('star')"
        />
        <Button
          testID="save"
          :label="COMMANDS.save.menuLabel"
          variant="outline"
          size="sm"
          :tooltip="COMMANDS.save.label"
          :shortcut="shortcutOf('save')"
          :disabled="saveDisabled"
          @press="() => run('save')"
        />
      </template>
      <template #status><CompileStatus /></template>
      <template #notices>
        <UpdateNotice />
        <MissingFontsNotice />
        <BlockedHostPrompt />
        <FileNotice :doc="doc" />
      </template>
      <template #sidebar>
        <WorkspaceSidebar :store="store" :selected="page?.id ?? null" :dirty="linked.dirty" @open="showPage" />
      </template>

      <template #editorStrip="{ pane }">
        <PaneBar :pane="pane" :title="pane.key === 'a' ? (page?.title ?? doc.title.value) : (page?.title ?? '')" />
        <Chip v-if="pane.key === 'a' && notice" label="Read-only" tone="warn" icon="warning" />
      </template>
      <template #editorStripEnd="{ pane }"><SourceSwitch v-if="showsPage(pane.key)" :pane="pane" /></template>
      <template #rail="{ pane }"><PaneRail :pane="pane" /></template>
      <template #previewStrip="{ pane }"><FollowToggle :pane="pane" /></template>
      <template #previewStripEnd="{ pane }"><ZoomBar :pane="pane" /></template>
      <template #editor="{ pane }">
        <!-- Each pane with a page has source mode (`src/source/`): its Typst over its block editor, which stays mounted. -->
        <View v-if="pane.key === 'a'" class="flex-1">
          <SourcePane :pane="pane" :editable="page ? readOnly === null : true" :name="page?.title ?? doc.title.value">
            <!-- A page: its editor writes to Yjs once checked. -->
            <View v-if="page" class="flex-1">
              <View v-if="notice" testID="read-only" class="border-b border-border bg-muted px-4 py-2">
                <Text class="text-sm text-muted-foreground">{{ notice }}</Text>
              </View>
              <Editor
                :pane="pane.key"
                v-for="generation in [pages.generation.value]"
                :key="generation"
                :content="blocks"
                :pageId="page?.id ?? null"
                ownsOptions
                :editable="readOnly === null"
                @ready="pages.ready"
                @session="sourceA.attach"
                @change="(b) => relayEdit('a', b, pages.edit)"
              />
            </View>
            <!-- A file: a new editor for each one opened, so undo stays within it. -->
            <View v-else class="flex-1">
              <Editor
                :pane="pane.key"
                v-for="generation in [doc.generation.value]"
                :key="generation"
                :content="Typst.toBlocks(doc.source.value)"
                @session="sourceA.attach"
                @change="(blocks) => (doc.source.value = Typst.toTypst(blocks))"
              />
            </View>
          </SourcePane>
        </View>
        <!-- The page opened to the side: edited here once both editors can carry edits to each other (`sync.ts`). -->
        <View v-else-if="showsPage(pane.key)" testID="side-page" class="flex-1">
          <SourcePane :pane="pane" :editable="readOnly === null && mirrors" :name="page?.title ?? ''">
            <Editor
              :pane="pane.key"
              v-for="generation in [pages.generation.value]"
              :key="generation"
              :content="blocks"
              :pageId="page?.id ?? null"
              :editable="readOnly === null && mirrors"
              @session="sourceB.attach"
              @change="(b) => relayEdit('b', b, pages.edit)"
            />
          </SourcePane>
        </View>
        <EmptyState
          v-else
          testID="pane-empty"
          icon="split"
          title="No page in this pane"
          description="Open a page to the side from its row's menu or the Page menu."
        >
          <template #actions>
            <Button label="Close this pane" variant="outline" size="sm" @press="() => run('toggle-split')" />
          </template>
        </EmptyState>
      </template>
      <template #preview="{ pane }">
        <!-- In source mode the preview compiles the typed text; its problems are underlined there. -->
        <PreviewPane
          v-if="showsPage(pane.key)"
          :pane="pane"
          :source="sourceModeOf(pane.key).previewSource(page ? pages.source.value : doc.source.value)"
          :engine="engineOf(pane.key)"
        />
      </template>
    </AppShell>
    <DialogHost />
  </View>
</template>
