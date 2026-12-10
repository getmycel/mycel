<script setup lang="ts">
// The shell with the preview lane's parts in its slots, and fakes behind
// them: an engine that compiles `good` to a page, `ERR` to an error and `SLOW`
// to a page after a while, and an editor with headings that remembers what it
// was asked to reveal. Buttons change the source; texts say what the fakes saw.
import { Text, View } from "nsh"
import { computed, ref } from "vue"
import DialogHost from "../../dialogs/DialogHost.vue"
import { loadPageFiles, type PageFileEntry } from "../../pane/pageFiles"
import { registerEditorBridge } from "../../pane/editor-bridge"
import PaneBar from "../../pane/PaneBar.vue"
import PaneRail from "../../pane/PaneRail.vue"
import { usePaneCommands } from "../../pane/paneCommands"
import { pageIn, secondPaneEngine, startPanes } from "../../pane/panes"
import { startPanePrefs } from "../../pane/prefs"
import { editorSideWidth } from "../../shell/sizes"
import AppShell from "../../shell/AppShell.vue"
import { run } from "../../shell/commands"
import Button from "../../ui/Button.vue"
import CompileStatus from "../CompileStatus.vue"
import { details, fakeBridge, fakePort, serialized, sleep } from "../fake"
import FollowToggle from "../FollowToggle.vue"
import { setEnginePort } from "../port"
import PreviewPane from "../PreviewPane.vue"
import ZoomBar from "../ZoomBar.vue"

// One pixel, so the Image has something to decode.
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

const source = ref("good")
const widths = ref("")
const engines = ref<number[]>([])
const revealed = ref("none")

const fake = fakePort({
  async compile(id, text, width) {
    widths.value = `${width}`
    if (!engines.value.includes(id)) engines.value = [...engines.value, id]
    if (text.includes("SLOW")) await sleep(700)
    if (text.includes("ERR")) {
      return { ok: false, pages: [], problems: [{ error: true, message: "unknown variable", file: "/doc.typ", start: 1, end: 3 }], blocked: [] }
    }
    return { ok: true, pages: [PIXEL], problems: [], blocked: [] }
  },
  async details() {
    return details({ filesRead: ["fig.png"], includes: [] })
  },
  async serialize(blocks) {
    return serialized(blocks, [[[0], 0, blocks.length]])
  },
})
setEnginePort(fake.port)

const heading = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] })
const editor = fakeBridge({
  async revealBlock(path) {
    revealed.value = path.join(".")
    return true
  },
})
editor.state.blocks = JSON.stringify({ type: "doc", content: [heading(1, "Intro"), heading(1, "Method"), heading(2, "Results")] })
registerEditorBridge("a", editor.bridge)

const files = ref<PageFileEntry[]>([
  { path: "ch1.typ", kind: "source" as const, key: "source:ch1.typ" },
  { path: "fig.png", kind: "asset" as const, key: "k1" },
  { path: "spare.png", kind: "asset" as const, key: "k2" },
])
/** After an add or a remove the page lists its files again (the pages lane does this with `Pages.files`). */
async function reloadFiles() {
  const loaded = await loadPageFiles("page-1")
  if (loaded.length) files.value = loaded
}

usePaneCommands({ pageOf: () => "page-1" })
void startPanePrefs()
void startPanes()

const engineOf = (key: string) => (key === "b" ? secondPaneEngine() : 1)
const showsPage = (key: string) => key === "a" || pageIn("b") !== null
const engineList = computed(() => engines.value.join(","))
</script>

<template>
  <View class="flex-1">
  <AppShell sidebarTitle="Pages" :blank="(pane) => !showsPage(pane.key)">
    <template #title>
      <View class="flex-row gap-4">
        <Text testID="fx-width" class="text-xs text-muted-foreground">width {{ widths }}</Text>
        <Text testID="fx-side-width" class="text-xs text-muted-foreground">side {{ editorSideWidth("a") }}</Text>
        <Text testID="fx-engines" class="text-xs text-muted-foreground">engines {{ engineList }}</Text>
        <Text testID="fx-revealed" class="text-xs text-muted-foreground">revealed {{ revealed }}</Text>
      </View>
    </template>
    <template #actions>
      <Button testID="fx-good" label="Good" size="sm" @press="() => (source = 'good')" />
      <Button testID="fx-bad" label="Bad" size="sm" @press="() => (source = 'ERR')" />
      <Button testID="fx-slow" label="Slow" size="sm" @press="() => (source = 'SLOW')" />
      <Button testID="fx-side" label="Side" size="sm" @press="() => run('open-to-side')" />
      <Button testID="fx-caret" label="Caret" size="sm" @press="() => run('show-caret')" />
    </template>
    <template #status><CompileStatus /></template>
    <template #sidebar><Text class="px-4 text-sm text-foreground">Sidebar</Text></template>
    <template #editorStrip="{ pane }"><PaneBar :pane="pane" title="Page one" /></template>
    <template #rail="{ pane }"><PaneRail :pane="pane" :files="files" pageId="page-1" @changed="reloadFiles" /></template>
    <template #previewStrip="{ pane }"><FollowToggle :pane="pane" /></template>
    <template #previewStripEnd="{ pane }"><ZoomBar :pane="pane" /></template>
    <template #editor="{ pane }"><Text :testID="`editor-${pane.key}`" class="p-4 text-sm text-foreground">editor {{ pane.key }}</Text></template>
    <template #preview="{ pane }"><PreviewPane :pane="pane" :source="source" :engine="engineOf(pane.key)" /></template>
  </AppShell>
  <DialogHost />
  </View>
</template>
