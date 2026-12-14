<script setup lang="ts">
// A pane's preview: the compiled pages of `source` drawn by Rust as PNGs at
// the pixel width they show at (so nothing scales them), the zoom, a click
// that selects the block, the mark `show-caret` leaves, and what the compile
// says: errors pinned on top over the last pages that compiled.
//
// The compile, the zoom and the jumps are the pane's session
// (`registry.ts`); this draws them and reports where the pages lie.
import { Image, Scroll, Text, View, type ViewRef } from "nsh"
import { computed, onUnmounted, ref, watch } from "vue"
import { editorBridge } from "../pane/editor-bridge"
import { previewFollow } from "../pane/prefs"
import { currentTheme, themeChoice } from "../shell/theme"
import type { PaneContext } from "../shell/layout"
import Button from "../ui/Button.vue"
import { libraryContents, setBlockedHosts, setMissingFonts } from "../library/library"
import { compileAsk, missingFonts } from "./compile"
import { sourceModeOf } from "../source/sourceMode"
import { holdPreview, previewFor, releasePreview } from "./registry"
import { PAGE_GAP, wheelFactor, zoomKey } from "./zoom"

/** `defaultArgs`: the page's `defaultTemplateArgs`, which its Typst doesn't carry. */
const props = defineProps<{ pane: PaneContext; source: string; engine: number; defaultArgs?: unknown }>()

const preview = previewFor(props.pane.key)
holdPreview(props.pane.key)
const { session, jumps } = preview
const { compile } = session
const root = ref<ViewRef>()
const scroller = ref<{ scrollTo(options: { x?: number; y?: number; animated?: boolean }): void }>()

watch(
  () => props.engine,
  (engine) => (preview.engine.value = engine),
  { immediate: true },
)
session.view.value = { scrollTo: (offset, animated) => scroller.value?.scrollTo({ y: offset, animated }) }

// ---- Compiling ----------------------------------------------------------------

/**
 * A hidden preview side (edit mode) still compiles, for the editor's rendered
 * blocks, which are cut from its pages: at the width it was last shown at,
 * after a pause in the typing (`compileAsk`). Shown again, it compiles at once.
 */
const shown = computed(() => props.pane.mode !== "edit")
const sourceOpen = computed(() => sourceModeOf(props.pane.key).open.value)
let lastShown = 0
watch(
  () => [props.source, shown.value, session.pixels.value, props.engine, sourceOpen.value, JSON.stringify(props.defaultArgs ?? null)] as const,
  (next, before) => {
    // The getter returns a new array each time, so it runs on any re-render of the pane
    // (a hover, a scroll): only a change to one of its values compiles.
    if (before && next.every((value, i) => Object.is(value, before[i]))) return
    const [source, visible, pixels, , open] = next
    if (visible && pixels > 0) lastShown = pixels
    const ask = compileAsk(visible, pixels, lastShown, open)
    // Showing the preview: what it has waited for compiles now.
    compile.request(source, ask.width, visible && before && !before[1] ? 0 : ask.wait, props.defaultArgs ?? null)
  },
  { immediate: true },
)
watch(
  () => [compile.details.value, session.room.value] as const,
  () => session.fitRemembered(),
)

// A font or package added to the library (here, or by another device through sync) may be
// what the last compile couldn't find: it compiles again, as no edit would make it.
watch(libraryContents, () => {
  if (compile.details.value?.unresolved.length) compile.flush()
})

// What the focused pane's compile tells the library: the hosts it refused and the fonts it lacked.
watch(
  () => [props.pane.focused, compile.blocked.value, compile.details.value] as const,
  ([focused, blocked, known]) => {
    if (!focused) return
    setBlockedHosts(blocked)
    setMissingFonts(missingFonts(known?.unresolved ?? []))
  },
  { immediate: true },
)
// ---- Jumps -----------------------------------------------------------------------

watch(
  () => editorBridge(props.pane.key),
  () => jumps.attach(),
  { immediate: true },
)
// Turning Follow on (or showing the preview beside the editor) lines them up at once.
watch(
  () => previewFollow.get() && props.pane.mode === "split",
  (on) => on && jumps.lineUp(),
)
// Back from the Typst source: the block editor finds its place again before the preview follows it.
watch(sourceOpen, (open, was) => {
  if (was && !open) jumps.sourceClosed()
})
onUnmounted(() => releasePreview(props.pane.key))

/** Where each error's block is (by path), looked up when the errors change. */
const located = ref<(number[] | null)[]>([])
watch(
  () => compile.errors.value,
  async (errors) => {
    located.value = errors.length ? await jumps.locate(errors).catch(() => []) : []
  },
  { immediate: true },
)
const pageRows = computed(() => compile.pages.value.map((src, n) => ({ src, n })))
const errorRows = computed(() => compile.errors.value.map((issue, n) => ({ issue, n, path: located.value[n] ?? null })))

// ---- Layout and input ---------------------------------------------------------------

const pageStyle = (i: number) => {
  const size = compile.details.value?.pageSizes[i]
  return size ? { width: session.width.value, aspectRatio: size.width / size.height } : { width: session.width.value }
}

/** How much the pages dim under a dark theme (a setting), as the alpha of a black layer over the paper. */
const dim = computed(() => (currentTheme.value.scheme === "dark" ? themeChoice.value.previewDim / 100 : 0))

function onPagePress(page: number, e: { position: { x: number; y: number } }) {
  root.value?.focus()
  const at = session.pointOn(page, e.position.x, e.position.y)
  void jumps.click(page, at.x, at.y).catch((error: unknown) => console.warn("the click found no block:", error))
}

function onKey(e: { key: string; modifiers: { control: boolean; platform: boolean; alt: boolean } }) {
  const action = zoomKey(e.key, e.modifiers)
  if (action === "in") session.zoomIn()
  else if (action === "out") session.zoomOut()
  else if (action === "reset") session.resetZoom()
}

function onWheel(e: { position: { y: number }; delta: { y: number }; deltaMode: "points" | "lines"; modifiers: { control: boolean; platform: boolean } }) {
  if (!e.modifiers.control && !e.modifiers.platform) return
  session.setZoom(session.scale.value * wheelFactor(e.delta.y, e.deltaMode), e.position.y)
}

/** A touchpad pinch: `delta` is the fraction the scale changed by. */
const onPinch = (e: { delta: number; position: { y: number } }) => session.setZoom(session.scale.value * (1 + e.delta), e.position.y)

/** The marker's place on page `i` in layout points, `null` when it isn't on it. */
const markerAt = (i: number) => {
  const m = session.marker.value
  if (!m || m.page !== i) return null
  const s = session.pointOn(i, 1, 1)
  return { left: m.x / s.x, top: m.y / s.y, shown: m.shown }
}
</script>

<template>
  <View
    ref="root"
    testID="preview"
    focusable
    accessibilityLabel="Preview"
    class="flex-1 bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    @keyDown="onKey"
    @wheel="onWheel"
    @pinch="onPinch"
  >
    <Scroll
      ref="scroller"
      class="flex-1"
      contentClass="items-center p-6"
      :zoomable="false"
      :scrollEventThrottle="16"
      @scroll="(e) => (session.scrollTop.value = e.offset.y)"
      @layout="(e) => ((session.room.value = e.bounds.size.width), (session.viewport.value = e.bounds.size.height))"
    >
      <View
        v-for="page in pageRows"
        :key="page.n"
        :testID="`page-${page.n + 1}`"
        class="relative bg-white shadow-md"
        :style="{ ...pageStyle(page.n), marginTop: page.n === 0 ? 0 : PAGE_GAP }"
        @layout="(e) => session.placePage(page.n, { top: e.bounds.origin.y, left: e.bounds.origin.x, width: e.bounds.size.width, height: e.bounds.size.height })"
        @press="(e) => onPagePress(page.n, e)"
      >
        <!-- A changed page is a new image: until it has loaded, the old one shows (no white flash). -->
        <Image :src="page.src" :placeholder="compile.previous.value[page.n]" :fadeDuration="0" accessibilityLabel="Page" class="w-full" />
        <View v-if="dim > 0" class="pointer-events-none absolute inset-0" :style="{ backgroundColor: `rgba(0, 0, 0, ${dim})` }" />
        <View
          v-if="markerAt(page.n)"
          testID="caret-marker"
          :class="`pointer-events-none absolute -ml-2 -mt-2 size-4 rounded-full border-2 border-primary bg-primary/30 transition-opacity duration-240 ease-in-out motion-reduce:transition-none ${markerAt(page.n)?.shown ? 'opacity-100' : 'opacity-0'}`"
          :style="{ left: markerAt(page.n)?.left, top: markerAt(page.n)?.top }"
        />
      </View>
      <Text v-if="!compile.settled.value" testID="rendering" class="py-8 text-sm text-muted-foreground">Rendering…</Text>
    </Scroll>

    <!-- Pinned over the pages, so a failed compile stays in sight while scrolling. -->
    <View
      v-if="errorRows.length || compile.failure.value"
      testID="preview-errors"
      class="absolute inset-x-3 top-3 max-h-60 gap-1 rounded-(--radius) border border-destructive bg-card p-3 shadow-sm"
    >
      <Text v-if="compile.stale.value" class="text-sm font-medium text-destructive">Showing the last version that compiled</Text>
      <Scroll class="max-h-48">
        <View v-for="row in errorRows" :key="row.n" class="flex-row items-center gap-2 py-0.5">
          <Text class="min-w-0 flex-1 text-sm text-destructive">{{ row.issue.message }}</Text>
          <Button
            v-if="row.path"
            label="Show in editor"
            size="sm"
            variant="outline"
            :testID="`show-error-${row.n}`"
            @press="() => void jumps.reveal(row.path ?? [])"
          />
        </View>
        <Text v-if="compile.failure.value" class="text-sm text-destructive">{{ compile.failure.value }}</Text>
      </Scroll>
    </View>
    <View v-if="compile.blocked.value.length" class="border-t border-border bg-card p-3">
      <Text class="text-sm text-muted-foreground">This page asks for {{ compile.blocked.value.join(", ") }}, which isn't allowed in this workspace.</Text>
    </View>
    <View v-if="session.note.value" testID="preview-note" class="absolute inset-x-3 bottom-3 items-center">
      <View class="rounded-(--radius) border border-border bg-popover px-3 py-1.5 shadow-md">
        <Text class="text-sm text-popover-foreground">{{ session.note.value }}</Text>
      </View>
    </View>
  </View>
</template>
