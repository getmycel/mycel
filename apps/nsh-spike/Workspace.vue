<script setup lang="ts">
// The window: the shell (`src/shell/`) filled with the document shown, a file
// or a workspace page. The header shows its title and Save; the File menu and
// its shortcuts are the file commands; the sidebar lists the workspace's
// pages; the first pane has the block editor and its live preview. Opening a
// file shows it; pressing a page shows that. The second pane has no page of
// its own yet.
import { Text, View } from "nsh"
import { Typst } from "mycel-native"
import { computed, watch } from "vue"
import Editor from "./src/editor/Editor.vue"
import { ENGINE, useDocument } from "./src/files/document"
import { useFileCommands } from "./src/files/fileCommands"
import FileNotice from "./src/files/FileNotice.vue"
import FileTitle from "./src/files/FileTitle.vue"
import PageTree from "./src/pages/PageTree.vue"
import { PAGE_ENGINE, usePages } from "./src/pages/pages"
import AppShell from "./src/shell/AppShell.vue"
import { COMMANDS, run, shortcutOf } from "./src/shell/commands"
import Button from "./src/ui/Button.vue"
import Chip from "./src/ui/Chip.vue"
import EmptyState from "./src/ui/EmptyState.vue"
import { editorBridge } from "./src/pane/editor-bridge"
import PaneBar from "./src/pane/PaneBar.vue"
import PaneRail from "./src/pane/PaneRail.vue"
import { usePaneCommands } from "./src/pane/paneCommands"
import { pageIn, secondPaneEngine, startPanes } from "./src/pane/panes"
import { startPanePrefs } from "./src/pane/prefs"
import { relayEdit } from "./src/pane/sync"
import CompileStatus from "./src/preview/CompileStatus.vue"
import FollowToggle from "./src/preview/FollowToggle.vue"
import PreviewPane from "./src/preview/PreviewPane.vue"
import { setPreviewHooks } from "./src/preview/registry"
import ZoomBar from "./src/preview/ZoomBar.vue"

const doc = useDocument()
const pages = usePages()
const { page, readOnly } = pages
/** The open page's blocks (`v-if` narrowing doesn't reach its children). */
const blocks = computed(() => page.value?.blocks ?? "")
/** Without a workspace (no data folder) the sidebar has no tree. */
const hasWorkspace = computed(() => !pages.error.value || pages.list.value.length > 0)

useFileCommands(doc)
usePaneCommands({ pageOf: () => page.value?.id ?? null })
void startPanePrefs()
void startPanes()
setPreviewHooks({ openPage: (id) => void pages.open(id) })

/** The engine pane `key` compiles in: the open document's or page's for the first, its own for the second. */
const engineOf = (key: string) => (key === "b" ? secondPaneEngine() : page.value ? PAGE_ENGINE : ENGINE)
/** Whether pane `key` shows the open page (the second does once the page is opened to the side). */
const showsPage = (key: string) => (key === "a" ? true : page.value !== null && pageIn("b") === page.value.id)

/** Both editors can take another pane's edits (`setBlocks`), so the second one may edit the page too. */
const mirrors = computed(() => !!editorBridge("a")?.setBlocks && !!editorBridge("b")?.setBlocks)

// A file opened (or reloaded) is what shows.
watch(doc.generation, () => pages.close())

/** What the read-only notice says, `null` while the page takes edits. */
const notice = computed(() => {
  const reason = readOnly.value
  if (reason === null || reason === "checking") return null
  return `Read-only here: the editor would change this page (at ${reason}), so edits aren't written.`
})
</script>

<template>
  <View class="flex-1 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] bg-background">
    <AppShell sidebarTitle="Pages" :blank="(pane) => !showsPage(pane.key)">
      <template #title><FileTitle :doc="doc" /></template>
      <template #actions>
        <Button
          testID="save"
          :label="COMMANDS.save.menuLabel"
          variant="outline"
          size="sm"
          :tooltip="COMMANDS.save.label"
          :shortcut="shortcutOf('save')"
          :disabled="!doc.dirty.value && doc.path.value !== null"
          @press="() => run('save')"
        />
      </template>
      <template #status><CompileStatus /></template>
      <template #notices><FileNotice :doc="doc" /></template>
      <template #sidebar>
        <PageTree v-if="hasWorkspace" :pages="pages" :selected="page?.id ?? null" @open="(id) => pages.open(id)" />
      </template>

      <template #editorStrip="{ pane }">
        <PaneBar :pane="pane" :title="pane.key === 'a' ? (page?.title ?? doc.title.value) : (page?.title ?? '')" />
        <Chip v-if="pane.key === 'a' && notice" label="Read-only" tone="warn" icon="warning" />
      </template>
      <template #rail="{ pane }"><PaneRail :pane="pane" /></template>
      <template #previewStrip="{ pane }"><FollowToggle :pane="pane" /></template>
      <template #previewStripEnd="{ pane }"><ZoomBar :pane="pane" /></template>
      <template #editor="{ pane }">
        <View v-if="pane.key === 'a'" class="flex-1">
          <!-- A page: its editor writes to Yjs once checked. -->
          <View v-if="page" class="flex-1">
            <View v-if="notice" testID="read-only" class="border-b border-border bg-muted px-4 py-2">
              <Text class="text-sm text-muted-foreground">{{ notice }}</Text>
            </View>
            <Editor
              v-for="generation in [pages.generation.value]"
              :key="generation"
              :content="blocks"
              :editable="readOnly === null"
              @ready="pages.ready"
              @change="(b) => relayEdit('a', b, pages.edit)"
            />
          </View>
          <!-- A file: a new editor for each one opened, so undo stays within it. -->
          <View v-else class="flex-1">
            <Editor
              v-for="generation in [doc.generation.value]"
              :key="generation"
              :content="Typst.toBlocks(doc.source.value)"
              @change="(blocks) => (doc.source.value = Typst.toTypst(blocks))"
            />
          </View>
        </View>
        <!-- The page opened to the side: edited here once both editors can carry edits to each other (`sync.ts`). -->
        <View v-else-if="showsPage(pane.key)" testID="side-page" class="flex-1">
          <Editor
            v-for="generation in [pages.generation.value]"
            :key="generation"
            :content="blocks"
            :editable="readOnly === null && mirrors"
            @change="(b) => relayEdit('b', b, pages.edit)"
          />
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
        <PreviewPane
          v-if="showsPage(pane.key)"
          :pane="pane"
          :source="page ? pages.source.value : doc.source.value"
          :engine="engineOf(pane.key)"
        />
      </template>
    </AppShell>
  </View>
</template>
