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
import { computed, onUnmounted, ref, shallowRef, watch } from "vue"
import Editor from "./src/editor/Editor.vue"
import EditorZoomBar from "./src/editor/EditorZoomBar.vue"
import { setPageOpener } from "./src/editor/links/pages"
import { ENGINE, useDocument } from "./src/files/document"
import { useFileCommands } from "./src/files/fileCommands"
import { useOpenFromOutside } from "./src/files/outside"
import { openPath } from "./src/native/files"
import { onRemotePageChange } from "./src/native/sync"
import { notify } from "./src/dialogs/toasts"
import { nameOf } from "./src/workspace/tree"
import FileNotice from "./src/files/FileNotice.vue"
import FileTitle from "./src/files/FileTitle.vue"
import HeaderTitle from "./src/workspace/HeaderTitle.vue"
import { PAGE_ENGINE, usePages } from "./src/pages/pages"
import AppShell from "./src/shell/AppShell.vue"
import DialogHost from "./src/dialogs/DialogHost.vue"
import { fileStem, useExportTarget } from "./src/dialogs/exports"
import { palettePagesOf, usePaletteSource } from "./src/dialogs/palette"
import { useUnsavedGuard } from "./src/dialogs/unsaved"
import UpdateNotice from "./src/dialogs/UpdateNotice.vue"
import BlockedHostPrompt from "./src/library/BlockedHostPrompt.vue"
import MissingFontsNotice from "./src/library/MissingFontsNotice.vue"
import { templateFiles, templateTitle, useTemplateSink } from "./src/library/newFromTemplate"
import { COMMANDS, register, run, shortcutOf } from "./src/shell/commands"
import Button from "./src/ui/Button.vue"
import Chip from "./src/ui/Chip.vue"
import EmptyState from "./src/ui/EmptyState.vue"
import { editorBridge } from "./src/pane/editor-bridge"
import PaneBar from "./src/pane/PaneBar.vue"
import PaneRail from "./src/pane/PaneRail.vue"
import { usePaneCommands } from "./src/pane/paneCommands"
import { loadPageFiles, type PageFileEntry } from "./src/pane/pageFiles"
import PaneFileView from "./src/pane/PaneFileView.vue"
import { showFile, shownPath } from "./src/pane/shownFile"
import { closePane, openToSide, pageIn, secondPaneEngine, showPage as setPanePage, startPanes } from "./src/pane/panes"
import { layout } from "./src/shell/layout"
import { useWindowTitle } from "./src/shell/windowTitle"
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
import { nativeBackend } from "./src/workspace/backend"
import { useWorkspaceCommands } from "./src/workspace/commands"
import { askClose, confirmDelete, confirmDeleteWorkspace } from "./src/workspace/confirm"
import { exportToFolder } from "./src/workspace/exportFolder"
import { pageFilesOf, useLinkedFiles } from "./src/workspace/linked"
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
  flush: () => pages.flush(),
  confirmDelete,
  confirmDeleteWorkspace,
})
/** Shows page `id` in the focused pane (`side`: beside it; the second pane has no page of its own yet). */
const showPage = (id: string, side: boolean) => (side ? openToSide(id) : void pages.open(id))
const pages = usePages({ changed: () => void store.refresh() })
const linked = useLinkedFiles(pages, store)
const doc = useDocument({ claim: async (opened) => (await store.openFile(opened.path, false, true)) !== null })
const { page, readOnly } = pages
// A page deleted elsewhere (another device, through sync) leaves the list without `removed`: the window lets it go too.
watch(store.pages, (list) => {
  const id = page.value?.id
  if (id !== undefined && store.readError.value === null && !list.some((p) => p.id === id)) pages.close()
})
/** Whether this window has shown a page: from then on, closing it (deleting it, say) leaves "No page open" instead of bringing back the starter. */
const hadPage = ref(false)
watch(
  () => page.value !== null,
  (has) => {
    if (has) hadPage.value = true
  },
  { immediate: true },
)
/** Whether the page the last launch left in the first pane was read (`startPanes`): until then, and until the page list is read, the window can't tell a page is coming. */
const panesRead = ref(false)
const launched = computed(() => panesRead.value && store.listed.value)
/** The first pane is for a page: it showed one, or the workspace has pages (at launch, or once sync brings them to a device that just joined). Only an empty workspace opens on the starter. */
const wantsPage = computed(() => hadPage.value || store.pages.value.some((p) => p.kind === "page"))
/** The first pane has nothing to show: no page, no file opened on its own and no edited starter (while a page opens, or the window launches, it is blank; after, it says so). */
const noPage = computed(() => page.value === null && (wantsPage.value || !launched.value) && doc.path.value === null && !doc.dirty.value)
/** The first pane says no page is open: the window has launched and nothing is opening. Until then its preview keeps the last page. */
const saysNoPage = computed(() => noPage.value && launched.value && !pages.loading.value)
/** The open page's blocks (`v-if` narrowing doesn't reach its children). */
const blocks = computed(() => page.value?.blocks ?? "")
const shown = computed(() => (page.value ? store.get(page.value.id) : undefined))
const linkedFile = computed(() => shown.value?.file ?? null)
// The window is titled after the page shown (with a dot while its file is unsaved), or the document opened on its own.
useWindowTitle(() =>
  page.value
    ? { title: shown.value?.title ?? page.value.title, dirty: linkedFile.value !== null && linked.dirty(page.value.id) }
    : noPage.value
      ? { title: null, dirty: false }
      : { title: doc.title.value, dirty: doc.dirty.value },
)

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
usePaneCommands({ pageOf: () => page.value?.id ?? null, filesChanged: () => reloadFiles() })
void startPanePrefs()
void startPanes().then(() => (panesRead.value = true))
setPreviewHooks({ openPage: (id) => void pages.open(id) })
// A link to a page in the editor (Ctrl/Cmd-click, the link bubble) opens it the same way.
setPageOpener((id) => showPage(id, false))

/** The engine pane `key` compiles in: the open document's or page's for the first, its own for the second. */
const engineOf = (key: string) => (key === "b" ? secondPaneEngine() : page.value || noPage.value ? PAGE_ENGINE : ENGINE)

// The pane that follows the window's open page: `pageIn("a")` says which page the first pane
// shows (closing the first pane moves the second's page there), and `sync.ts` carries edits
// between panes that show one page.
watch(
  () => page.value?.id ?? null,
  (id) => setPanePage("a", id),
  { immediate: true },
)
watch(
  () => pageIn("a"),
  (id) => {
    if (id !== null && id !== (page.value?.id ?? null)) void pages.open(id)
  },
)

// The second pane shows the page the first shows (a mirror: Rust opens one document per
// page, with no count of who has it), or a page of its own, opened here on its own engine.
const pagesB = usePages({ changed: () => void store.refresh(), engine: secondPaneEngine })
watch(
  [() => pageIn("b"), () => page.value?.id ?? null, () => layout.value.split],
  ([want, shownA, split]) => {
    if (!split || want === null) pagesB.close()
    // The first pane has it: it is the one open page, this pane mirrors it.
    else if (want === shownA) pagesB.forget()
    else if (pagesB.page.value?.id !== want) void pagesB.open(want)
  },
  { immediate: true },
)
/** Whether the second pane has a page open of its own (not the first pane's). */
const ownSide = computed(() => pagesB.page.value !== null && pagesB.page.value.id === pageIn("b"))
/** Whether pane `key` shows a page (the second: the first's, or its own once opened). */
const showsPage = (key: string) => {
  if (key === "a") return !saysNoPage.value
  const want = pageIn("b")
  return want !== null && (ownSide.value || (page.value !== null && page.value.id === want))
}
/** The page pane `key` shows. */
const pageOf = (key: string) => (key === "b" && ownSide.value ? pagesB.page.value : page.value)
/** What the second pane's editor starts from: its own page's blocks, or the first pane's as they are now. Read when the editor is made, not cached: the bridge's blocks are not reactive, and a cached read would keep an older document. */
const sideBlocks = () => (ownSide.value ? (pagesB.page.value?.blocks ?? "") : (editorBridge("a")?.blocks() ?? blocks.value))
/** The second pane's page's source (the preview's). */
const sourceOfB = computed(() => (ownSide.value ? pagesB.source.value : pages.source.value))
/** Both editors can take another pane's edits (`setBlocks`), so a mirror may edit the page too. */
const mirrors = computed(() => !!editorBridge("a")?.setBlocks && !!editorBridge("b")?.setBlocks)
/** Whether the second pane's editor takes edits. */
const sideEditable = computed(() => (ownSide.value ? pagesB.readOnly.value === null : readOnly.value === null && mirrors.value))
/** A second pane's edit: written to its own page, or carried to the first pane's editor and written there. */
const sideChange = (b: string) => (ownSide.value ? pagesB.edit(b) : relayEdit("b", b, pages.edit))
// The second pane's own page saves with the window's.
onUnmounted(() => pagesB.close())
// A page another device changed opens again in each pane showing it, once
// the user pauses.
const stopRemote = onRemotePageChange((id) => {
  pages.remoteChanged(id)
  pagesB.remoteChanged(id)
})
onUnmounted(stopRemote)

// The rail's Files tab: each pane's page's files, read when the page opens.
const filesA = shallowRef<readonly PageFileEntry[]>([])
const filesB = shallowRef<readonly PageFileEntry[]>([])
const fileReads = { a: 0, b: 0 }
function readFiles(key: "a" | "b", id: string | null, into: typeof filesA) {
  const read = ++fileReads[key]
  void loadPageFiles(id).then((files) => {
    if (fileReads[key] === read) into.value = files
  })
}
/** The page whose files pane `key`'s rail lists: its own, or (the second pane) the first's while it mirrors it. */
const filesPageOf = (key: "a" | "b"): string | null => {
  if (key === "a") return page.value?.id ?? null
  if (ownSide.value) return pagesB.page.value?.id ?? null
  const want = pageIn("b")
  return want !== null && want === page.value?.id ? want : null
}
watch([() => filesPageOf("a"), () => pages.generation.value], ([id]) => readFiles("a", id, filesA), { immediate: true })
watch([() => filesPageOf("b"), () => pagesB.generation.value], ([id]) => readFiles("b", id, filesB), { immediate: true })
/** A rail added or deleted files: both panes list them again (the second may mirror the first's page). */
const reloadFiles = () => {
  readFiles("a", filesPageOf("a"), filesA)
  readFiles("b", filesPageOf("b"), filesB)
}
useWorkspaceCommands(store, () => page.value?.id ?? null)
// Save writes an open file's page to its file; without one, the document.
onUnmounted(
  register(
    "save",
    () => (page.value && linkedFile.value ? linked.save(page.value.id) : doc.save()),
    () => (page.value && linkedFile.value ? linked.dirty(page.value.id) : !noPage.value),
  ),
)
// Save As links the shown page to the file it writes (a workspace page leaves for Open files); without one, the document.
onUnmounted(register("save-as", () => (page.value ? linked.saveAs(page.value.id) : doc.saveAs()), () => !noPage.value))
// Export to folder writes the shown page as `<name>/main.typ` with its files in a folder the user picks.
onUnmounted(
  register(
    "export-to-folder",
    async () => {
      const id = page.value?.id
      if (!id) return
      pages.flush()
      try {
        const name = fileStem(store.get(id)?.title || "Untitled")
        const main = await exportToFolder(name, pages.source.value, await pageFilesOf(id))
        if (main) notify(`Exported to ${main}`)
      } catch (error) {
        notify(`Couldn't export to the folder: ${error instanceof Error ? error.message : String(error)}`, true)
      }
    },
    () => page.value !== null,
  ),
)


// The dialogs lane's hooks: the palette lists the workspace's pages, closing asks about an
// unsaved file, and Export acts on what is shown (a page or the opened file).
usePaletteSource(() => palettePagesOf(store.pages.value), (id) => showPage(id, false))
useUnsavedGuard(() => [
  ...(doc.dirty.value ? [doc.title.value] : []),
  // An open file's page with edits not saved to its file (main's `unsavedPages`).
  ...(page.value && linkedFile.value && linked.dirty(page.value.id) ? [`${shown.value?.title || "Untitled"} (${linkedFile.value.split(/[\\/]/).pop()})`] : []),
])
useExportTarget({
  engineId: () => (page.value ? PAGE_ENGINE : ENGINE),
  title: () => (page.value ? store.pages.value.find((p) => p.id === page.value?.id)?.title || "Untitled" : doc.title.value),
  source: () => (page.value ? pages.source.value : doc.source.value),
  from: () => (page.value ? null : doc.path.value),
  flush: () => pages.flush(),
  // A page's files go with a .typ export, which is then a .zip; an opened file's own are beside it on disk.
  files: async () => (page.value ? await pageFilesOf(page.value.id) : []),
  shows: () => !noPage.value,
})
// "New from template…" makes a page of the template's starter and shows it; a failure is told by the dialog that asked.
useTemplateSink(async (starter, spec) => {
  const id = await store.addFromTemplate(templateTitle(starter, spec), starter.source, templateFiles(starter))
  if (id === undefined) throw new Error(store.message.value || "the page couldn't be made")
})

// A file opened (or reloaded) as the standalone document is what shows.
watch(doc.generation, () => pages.close())

/** What the read-only notice says, `null` while the page takes edits. */
const notice = computed(() => {
  const reason = readOnly.value
  if (reason === null || reason === "checking") return null
  return `Read-only here: the editor would change this page (at ${reason}), so edits aren't written.`
})
const saveDisabled = computed(() => (page.value && linkedFile.value ? !linked.dirty(page.value.id) : noPage.value || (!doc.dirty.value && doc.path.value !== null)))
/** The titles of the two panes, for the switch a narrow window shows (the title now: a rename shows at once; a pane without a page: empty). */
const titleOf = (shownPage: { id: string; title: string } | null) => (shownPage ? (store.get(shownPage.id)?.title ?? shownPage.title) : "")
const paneTitles = () => ({
  a: page.value ? titleOf(page.value) : noPage.value ? "" : doc.title.value,
  b: showsPage("b") ? titleOf(pageOf("b")) : "",
})
/** Each pane's source mode (`src/source/`): its block editor says which document it shows. */
const sourceA = sourceModeOf("a")
const sourceB = sourceModeOf("b")
</script>
<template>
  <View class="flex-1 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] bg-background">
    <AppShell sidebarTitle="Pages" :blank="(pane) => !showsPage(pane.key)" :paneTitles="paneTitles">
      <!-- A page: its crumbs, title, star or file badge; the document opened on its own: its title. -->
      <template #title>
        <HeaderTitle v-if="page" :store="store" :pageId="page?.id ?? ''" :dirty="linked.dirty" @open="(id) => showPage(id, false)" />
        <FileTitle v-else-if="!noPage" :doc="doc" />
      </template>
      <template #actions>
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
        <FileNotice v-if="page && linkedFile" :doc="linked.notices" />
        <FileNotice v-else-if="!noPage" :doc="doc" />
      </template>
      <template #sidebar>
        <WorkspaceSidebar :store="store" :selected="page?.id ?? null" :dirty="linked.dirty" @open="showPage" />
      </template>

      <template #editorStrip="{ pane }">
        <!-- The title now (`titleOf`): a page made Untitled follows its first heading. -->
        <PaneBar :pane="pane" :title="pane.key === 'b' ? paneTitles().b : paneTitles().a" />
        <Chip v-if="pane.key === 'a' && notice" label="Read-only" tone="warn" icon="warning" />
      </template>
      <template #editorStripEnd="{ pane }">
        <View v-if="showsPage(pane.key)" class="flex-row items-center gap-2">
          <EditorZoomBar :pane="pane" />
          <SourceSwitch :pane="pane" />
        </View>
      </template>
      <template #rail="{ pane }">
        <PaneRail
          :pane="pane"
          :files="pane.key === 'b' ? filesB : filesA"
          :pageId="filesPageOf(pane.key)"
          :current="shownPath(pane.key)"
          @show="(path) => showFile(pane.key, path)"
          @changed="reloadFiles"
        />
      </template>
      <template #previewStrip="{ pane }"><FollowToggle :pane="pane" /></template>
      <template #previewStripEnd="{ pane }"><ZoomBar :pane="pane" /></template>
      <template #editor="{ pane }">
        <!-- Each pane with a page has source mode (`src/source/`): its Typst over its block editor, which stays mounted. -->
        <!-- A page's other files show over its editor (`PaneFileView.vue`), which then takes no source mode. -->
        <View v-if="pane.key === 'a' && !saysNoPage" class="flex-1">
        <PaneFileView :pane="pane" :pageId="filesPageOf('a')" :files="filesA" :source="page ? pages.source.value : ''">
          <SourcePane :pane="pane" :editable="(page ? readOnly === null : true) && shownPath('a') === null" :name="page?.title ?? doc.title.value">
            <!-- A page: its editor writes to Yjs once checked. -->
            <View v-if="page" class="flex-1">
              <View v-if="notice" testID="read-only" class="border-b border-border bg-muted px-4 py-2">
                <Text class="text-sm text-muted-foreground">{{ notice }}</Text>
              </View>
              <Editor
                v-for="generation in [pages.generation.value]"
                :key="generation"
                :content="blocks"
                :pageId="page?.id ?? null"
                ownsOptions
                :editable="readOnly === null"
                pane="a"
                @ready="pages.ready"
                @session="sourceA.attach"
                @filesChanged="reloadFiles"
                @change="(b) => relayEdit('a', b, pages.edit)"
              />
            </View>
            <!-- A file: a new editor for each one opened, so undo stays within it (none while a page opens after one closed). -->
            <View v-else-if="!noPage" class="flex-1">
              <Editor
                v-for="generation in [doc.generation.value]"
                :key="generation"
                :content="Typst.toBlocks(doc.source.value)"
                pane="a"
                @session="sourceA.attach"
                @change="(blocks) => (doc.source.value = Typst.toTypst(blocks))"
              />
            </View>
          </SourcePane>
        </PaneFileView>
        </View>
        <!-- The first pane after its page closed with none opening in its place. -->
        <EmptyState
          v-else-if="pane.key === 'a'"
          testID="no-page"
          icon="page"
          title="No page open"
          description="Open a page from the sidebar, or make a new one."
        >
          <template #actions>
            <Button testID="no-page-new" :label="COMMANDS['new-page'].label" size="sm" @press="() => run('new-page')" />
          </template>
        </EmptyState>
        <!-- A page opened to the side: the first pane's page (edits are carried between the two editors, `sync.ts`) or its own. -->
        <View v-else-if="showsPage(pane.key)" testID="side-page" class="flex-1">
          <PaneFileView :pane="pane" :pageId="filesPageOf('b')" :files="filesB" :source="sourceOfB">
          <SourcePane :pane="pane" :editable="sideEditable && shownPath('b') === null" :name="pageOf('b')?.title ?? ''">
            <Editor
              v-for="generation in [ownSide ? pagesB.generation.value : pages.generation.value]"
              :key="generation"
              :content="sideBlocks()"
              :pageId="pageOf('b')?.id ?? null"
              :editable="sideEditable"
              pane="b"
              @ready="(b) => (ownSide ? pagesB.ready(b) : undefined)"
              @session="sourceB.attach"
              @filesChanged="reloadFiles"
              @change="sideChange"
            />
          </SourcePane>
          </PaneFileView>
        </View>
        <EmptyState
          v-else
          testID="pane-empty"
          icon="split"
          title="No page in this pane"
          description="Open a page to the side from its row's menu or the Page menu."
        >
          <template #actions>
            <Button label="Close this pane" variant="outline" size="sm" @press="() => closePane('b')" />
          </template>
        </EmptyState>
      </template>
      <template #preview="{ pane }">
        <!-- In source mode the preview compiles the typed text; its problems are underlined there. -->
        <PreviewPane
          v-if="showsPage(pane.key)"
          :pane="pane"
          :source="sourceModeOf(pane.key).previewSource(pane.key === 'b' ? sourceOfB : page || noPage ? pages.source.value : doc.source.value)"
          :engine="engineOf(pane.key)"
          :defaultArgs="(pane.key === 'b' && ownSide ? pagesB.attrs.value : page ? pages.attrs.value : {}).defaultTemplateArgs ?? null"
        />
      </template>
    </AppShell>
    <DialogHost />
  </View>
</template>
