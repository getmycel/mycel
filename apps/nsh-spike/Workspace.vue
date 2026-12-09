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
import DialogHost from "./src/dialogs/DialogHost.vue"
import { useExportTarget } from "./src/dialogs/exports"
import { palettePagesOf, usePaletteSource } from "./src/dialogs/palette"
import { useUnsavedGuard } from "./src/dialogs/unsaved"
import UpdateNotice from "./src/dialogs/UpdateNotice.vue"
import BlockedHostPrompt from "./src/library/BlockedHostPrompt.vue"
import MissingFontsNotice from "./src/library/MissingFontsNotice.vue"
import { COMMANDS, run, shortcutOf } from "./src/shell/commands"
import Button from "./src/ui/Button.vue"
import Chip from "./src/ui/Chip.vue"
import EmptyState from "./src/ui/EmptyState.vue"
import Preview from "./Preview.vue"

const doc = useDocument()
const pages = usePages()
const { page, readOnly } = pages
/** The open page's blocks (`v-if` narrowing doesn't reach its children). */
const blocks = computed(() => page.value?.blocks ?? "")
/** Without a workspace (no data folder) the sidebar has no tree. */
const hasWorkspace = computed(() => !pages.error.value || pages.list.value.length > 0)

useFileCommands(doc)

// The dialogs lane's hooks: the palette lists the workspace's pages, closing asks about an
// unsaved file, and Export acts on what is shown (a page or the opened file).
usePaletteSource(() => palettePagesOf(pages.list.value), (id) => pages.open(id))
useUnsavedGuard(() => (doc.dirty.value ? [doc.title.value] : []))
useExportTarget({
  engineId: () => (page.value ? PAGE_ENGINE : ENGINE),
  title: () => (page.value ? pages.list.value.find((p) => p.id === page.value?.id)?.title || "Untitled" : doc.title.value),
  source: () => (page.value ? pages.source.value : doc.source.value),
  from: () => (page.value ? null : doc.path.value),
  flush: () => pages.flush(),
})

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
    <AppShell sidebarTitle="Pages" :blank="(pane) => pane.key === 'b'">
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
      <template #notices>
        <UpdateNotice />
        <MissingFontsNotice />
        <BlockedHostPrompt />
        <FileNotice :doc="doc" />
      </template>
      <template #sidebar>
        <PageTree v-if="hasWorkspace" :pages="pages" :selected="page?.id ?? null" @open="(id) => pages.open(id)" />
      </template>

      <template #editorStrip="{ pane }">
        <Chip v-if="pane.key === 'a' && notice" label="Read-only" tone="warn" icon="warning" />
      </template>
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
              @change="pages.edit"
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
        <EmptyState
          v-else
          testID="pane-empty"
          icon="split"
          title="No page in this pane"
          description="Pages open in the first pane for now."
        >
          <template #actions>
            <Button label="Close this pane" variant="outline" size="sm" @press="() => run('toggle-split')" />
          </template>
        </EmptyState>
      </template>
      <template #preview="{ pane }">
        <View v-if="pane.key === 'a'" class="flex-1">
          <Preview v-if="page" :source="pages.source.value" :engine="PAGE_ENGINE" />
          <Preview v-else :source="doc.source.value" :engine="ENGINE" />
        </View>
      </template>
    </AppShell>
    <DialogHost />
  </View>
</template>
