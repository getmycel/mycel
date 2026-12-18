<script setup lang="ts">
// A pane's document rail, connected: the headings come from the pane's
// editor (its bridge), the files from the page (`files`, the pages lane's),
// which of them the last compile read from the pane's preview. The fold is
// the remembered one, except beside a narrow editor side, where it shows
// folded unless the user opened it there.
import { View } from "nsh"
import { computed, onUnmounted, shallowRef, watch } from "vue"
import { notify } from "../dialogs/toasts"
import type { PickedBytes } from "../library/pick"
import { QUIET } from "../preview/jump"
import { holdPreview, previewFor, releasePreview } from "../preview/registry"
import { sourceModeOf } from "../source/sourceMode"
import type { PaneContext } from "../shell/layout"
import { editorSideWidth } from "../shell/sizes"
import DocumentRail from "./DocumentRail.vue"
import { editorBridge } from "./editor-bridge"
import { addPageFiles, removePageFiles, type PageFileEntry } from "./pageFiles"
import { parseBibtex } from "../editor/refs/bibtex"
import { isBibFile, readPageText } from "./fileViews"
import { headingNumbers, withNumbers } from "./numbers"
import { railFolded, railTab } from "./prefs"
import { glideNextLayout } from "../ui/motion"
import { createRail, filesAskOf, NARROW_SIDE, openedWhileNarrow, setOpenedWhileNarrow, shownFolded, takeFilesAsk } from "./rail"

const props = defineProps<{
  pane: PaneContext
  /** The page's files besides `main.typ`. */
  files?: readonly PageFileEntry[]
  /** The file shown, `null` for the main document. */
  current?: string | null
  /** The page the files belong to; without it the rail only lists them. */
  pageId?: string | null
}>()
const emit = defineEmits<{
  show: [path: string | null]
  /** Files were added or removed: the page's list changed, load it again. */
  changed: []
}>()

const sourceOpen = computed(() => sourceModeOf(props.pane.key).open.value)
const rail = createRail({ hidden: () => sourceOpen.value })
// Held for the rail's life: the preview can go (no page open) and come back while the rail stays.
const { session } = previewFor(props.pane.key)
holdPreview(props.pane.key)
onUnmounted(() => releasePreview(props.pane.key))
// Back from the Typst source: the current heading is read again once the editor has found its place.
watch(sourceOpen, (open, was) => {
  if (was && !open) setTimeout(() => rail.refresh(), QUIET)
})

watch(
  () => editorBridge(props.pane.key),
  (bridge) => rail.attach(bridge),
  { immediate: true },
)
onUnmounted(() => rail.dispose())

/** The numbers the last compile printed before the headings, by `entryKey`. */
const numbers = shallowRef<ReadonlyMap<string, string> | null>(null)
async function renumber() {
  const bridge = editorBridge(props.pane.key)
  const compile = session.compile
  if (!bridge || !compile.ok.value) return
  numbers.value = (await headingNumbers(rail.outline.value, bridge.blocks(), compile.compiled.value, session.engine())) ?? numbers.value
}
watch([() => session.compile.details.value, () => rail.outline.value], () => void renumber())
const numbered = computed(() => withNumbers(rail.outline.value, numbers.value))

/** The entry count of each of the page's bibliographies, read again after each compile (a .bib typed in is saved, then compiled). */
const bibEntries = shallowRef<ReadonlyMap<string, number>>(new Map())
let bibReads = 0
watch(
  () => [props.pageId, props.files, session.compile.used.value] as const,
  async ([id, files]) => {
    const read = ++bibReads
    const counts = new Map<string, number>()
    for (const file of id ? (files ?? []) : []) {
      if (file.kind !== "source" || !isBibFile(file.path)) continue
      const text = await readPageText(id ?? "", file.path)
      if (text !== null) counts.set(file.path, parseBibtex(text).length)
    }
    if (read === bibReads) bibEntries.value = counts
  },
  { immediate: true },
)

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`
async function addFiles(picked: PickedBytes[]) {
  if (!props.pageId) return
  try {
    const added = await addPageFiles(props.pageId, picked, (props.files ?? []).map((file) => file.path))
    notify(added.length === 1 ? `Added ${added[0]}` : `Added ${plural(added.length, "file")}`)
  } catch (error) {
    notify(`Couldn't add the files: ${error instanceof Error ? error.message : String(error)}`)
  }
  emit("changed")
}
async function removeFiles(paths: string[]) {
  if (!props.pageId) return
  // A deleted file can't stay shown: the pane goes back to the main document.
  if (props.current != null && paths.includes(props.current)) emit("show", null)
  try {
    await removePageFiles(props.pageId, paths)
    notify(`Deleted ${paths.length === 1 ? paths[0] : plural(paths.length, "file")}`)
  } catch (error) {
    notify(`Couldn't delete the files: ${error instanceof Error ? error.message : String(error)}`)
  }
  emit("changed")
}

const narrow = computed(() => {
  const width = editorSideWidth(props.pane.key)
  return width !== null && width < NARROW_SIDE
})

watch(narrow, (now) => !now && setOpenedWhileNarrow(props.pane.key, false))

const folded = computed(() => shownFolded(railFolded.get(), narrow.value, openedWhileNarrow(props.pane.key)))
function fold(next: boolean) {
  glideNextLayout()
  if (narrow.value) setOpenedWhileNarrow(props.pane.key, !next)
  else railFolded.set(next)
}

// "Files…" for a page with files: the rail opens on its Files tab, once per ask (a page without files
// gets the file picker instead, `paneCommands.ts`).
watch(
  () => filesAskOf(props.pane.key)?.seq,
  () => {
    const ask = takeFilesAsk(props.pane.key)
    if (ask === null || ask.page !== props.pageId) return
    railTab.set("files")
    fold(false)
  },
  { immediate: true },
)
</script>

<template>
  <!-- In a View: nsh-vue reads a root component's props where this rail is drawn,
       so a change of its outline would draw the slot, and a new rail, again. -->
  <View class="flex-row">
    <DocumentRail
      :outline="numbered"
      :active="rail.active()"
      :entries="props.files ?? []"
      :includes="session.compile.details.value?.includes ?? []"
      :used="session.compile.used.value"
      :current="props.current ?? null"
      :bibEntries="bibEntries"
      :folded="folded"
      @jump="(entry) => void rail.jump(entry)"
      @show="(path) => emit('show', path)"
      @fold="fold"
      @add="(picked) => void addFiles(picked)"
      @remove="(paths) => void removeFiles(paths)"
      @failed="notify"
    />
  </View>
</template>
