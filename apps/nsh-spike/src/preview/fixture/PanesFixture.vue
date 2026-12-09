<script setup lang="ts">
// The shell with the real parts in it, as the window puts them together: the
// block editor in each pane (its bridge registered), the real engine behind
// the preview (the default port), the rail beside the editor and the relay
// between two panes showing one page (`pane/sync.ts`). The page's blocks live
// here, as the pages lane keeps them in Rust: `write` stores what an editor
// changed and counts it, `source` is the page's Typst.
//
// Texts say what the tests check: the caret and the preview's scroll of each
// pane, how many edits were written, the page's Typst.
import { Text, View } from "nsh"
import { Typst } from "mycel-native"
import { computed, ref, watch } from "vue"
import Editor from "../../editor/Editor.vue"
import { editorBridge } from "../../pane/editor-bridge"
import PaneBar from "../../pane/PaneBar.vue"
import PaneRail from "../../pane/PaneRail.vue"
import { usePaneCommands } from "../../pane/paneCommands"
import { pageIn, secondPaneEngine, showPage, startPanes } from "../../pane/panes"
import { startPanePrefs } from "../../pane/prefs"
import { relayEdit } from "../../pane/sync"
import AppShell from "../../shell/AppShell.vue"
import { run } from "../../shell/commands"
import type { PaneKey } from "../../shell/layout"
import Button from "../../ui/Button.vue"
import FollowToggle from "../FollowToggle.vue"
import PreviewPane from "../PreviewPane.vue"
import { DOC_FILE } from "../jump"
import { enginePort } from "../port"
import { previewIn } from "../registry"
import ZoomBar from "../ZoomBar.vue"

/** Blocks: [0] Alpha, [1] first, [2] Beta, [3] second, [4..33] filler, [34] Gamma, [35] last. */
const filler = Array.from(
  { length: 30 },
  (_, i) => `Filler paragraph ${i + 1} runs on long enough that the page fills up and the editor has plenty to scroll through.`,
).join("\n\n")
const props = defineProps<{ /** The headings are numbered ("1.1"): a set rule is the first block. */ numbered?: boolean }>()
const START = `${props.numbered ? '#set heading(numbering: "1.1")\n\n' : ""}= Alpha\n\nfirst paragraph\n\n== Beta\n\nsecond paragraph\n\n${filler}\n\n= Gamma\n\nlast paragraph\n`

/** The page as the pages lane holds it: its blocks as last written. */
const first = Typst.toBlocks(START)
const blocks = ref(first)
const source = ref(START)
const writes = ref(0)
function write(next: string) {
  writes.value++
  blocks.value = next
  source.value = Typst.toTypst(next)
}

void startPanePrefs()
// The first pane shows the page, as the window keeps it (`pageIn("a")`); the second opens it to the side.
void startPanes().then(() => showPage("a", "page-1"))
usePaneCommands({ pageOf: () => "page-1" })

const showsPage = (key: string) => key === "a" || pageIn("b") !== null
const engineOf = (key: string) => (key === "b" ? secondPaneEngine() : 1)
/** A pane opened after edits starts from the document as the other pane has it now. */
const startBlocks = (key: PaneKey) => (key === "b" ? (editorBridge("a")?.blocks() ?? first) : first)

/** Each pane's caret, as text: `path text`. */
const caret = { a: ref("-"), b: ref("-") }
function follow(key: PaneKey) {
  watch(
    () => editorBridge(key),
    (bridge) => {
      if (!bridge) return
      const update = () => {
        const at = bridge.caret()
        caret[key].value = at ? `${at.path.join(".")} ${JSON.stringify(at.text)}` : "none"
      }
      bridge.onCaretMove(update)
      bridge.onChange(update)
      update()
    },
    { immediate: true },
  )
}
follow("a")
follow("b")

/** Where `text` is on the first pane's pages, for a test to press there: `page x y width` in Typst points. */
const where = ref("")
async function locate(text: string) {
  const offset = new TextEncoder().encode(source.value.slice(0, source.value.indexOf(text))).length
  const [point] = await enginePort().jumpFromCursor(1, DOC_FILE, offset)
  const width = previewIn("a")?.session.pageWidth(0) ?? 0
  where.value = point ? `${point.page} ${point.x.toFixed(1)} ${point.y.toFixed(1)} ${width.toFixed(1)}` : "none"
}

const scrolled = (key: PaneKey) => Math.round(previewIn(key)?.session.scrollTop.value ?? 0)
const tail = computed(() => source.value.slice(-60))

/** The first pane editor's scroll as its bridge reports it: `offset viewport content`. */
const probe = ref("")
function measure() {
  const at = editorBridge("a")?.scroll()
  probe.value = at ? `${at.offset} ${Math.round(at.viewport)} ${Math.round(at.content)}` : "none"
}
const scrollTo = (offset: number) => editorBridge("a")?.scrollTo(offset, false)
</script>

<template>
  <AppShell sidebarTitle="Pages" :blank="(pane) => !showsPage(pane.key)">
    <template #title>
      <View class="flex-row gap-4">
        <Text testID="fx-caret-a" class="text-xs text-muted-foreground">caret a {{ caret.a.value }}</Text>
        <Text testID="fx-caret-b" class="text-xs text-muted-foreground">caret b {{ caret.b.value }}</Text>
        <Text testID="fx-scroll-a" class="text-xs text-muted-foreground">preview a {{ scrolled("a") }}</Text>
        <Text testID="fx-probe" class="text-xs text-muted-foreground">probe {{ probe }}</Text>
        <Text testID="fx-writes" class="text-xs text-muted-foreground">writes {{ writes }}</Text>
        <Text testID="fx-where" class="text-xs text-muted-foreground">where {{ where }}</Text>
      </View>
    </template>
    <template #actions>
      <Button testID="fx-side" label="Side" size="sm" @press="() => run('open-to-side')" />
      <Button testID="fx-show-caret" label="Caret" size="sm" @press="() => run('show-caret')" />
      <Button testID="fx-scroll-0" label="To top" size="sm" @press="() => scrollTo(0)" />
      <Button testID="fx-scroll-400" label="To 400" size="sm" @press="() => scrollTo(400)" />
      <Button testID="fx-scroll-end" label="To end" size="sm" @press="() => scrollTo(100000)" />
      <Button testID="fx-measure" label="Measure" size="sm" @press="measure" />
      <Button testID="fx-where-second" label="Where" size="sm" @press="() => void locate('second paragraph')" />
    </template>
    <template #sidebar><Text testID="fx-source" class="px-4 text-xs text-foreground">{{ tail }}</Text></template>
    <template #editorStrip="{ pane }"><PaneBar :pane="pane" title="Page one" /></template>
    <template #rail="{ pane }"><PaneRail :pane="pane" /></template>
    <template #previewStrip="{ pane }"><FollowToggle :pane="pane" /></template>
    <template #previewStripEnd="{ pane }"><ZoomBar :pane="pane" /></template>
    <template #editor="{ pane }">
      <Editor
        v-if="showsPage(pane.key)"
        :pane="pane.key"
        :content="startBlocks(pane.key)"
        @change="(b) => relayEdit(pane.key, b, write)"
      />
    </template>
    <template #preview="{ pane }">
      <PreviewPane v-if="showsPage(pane.key)" :pane="pane" :source="source" :engine="engineOf(pane.key)" />
    </template>
  </AppShell>
</template>
