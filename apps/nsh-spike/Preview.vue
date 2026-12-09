<script setup lang="ts">
// The compiled pages of `source`, compiled again 150 ms after it last
// changed. A compile that fails keeps the last pages and shows its errors.
//
// Rust draws the pages as PNGs (`ext/mycel-native/src/pages.rs`) at the
// pixel width they show at, so nothing scales them: sharp, and drawn again
// when that width changes (a wider window, another screen).
import { Image, Scroll, Text, View, pixelRatio } from "nsh"
import { Typst, type Problem } from "mycel-native"
import { computed, ref, watch } from "vue"

const props = defineProps<{ source: string; engine: number }>()
/** Each compile's `source` and its problems (source mode underlines them; `src/source/`). */
const emit = defineEmits<{ compiled: [result: { source: string; problems: Problem[] }] }>()

const pages = ref<string[]>([])
/** The pages shown before `pages`: each stays until its replacement has loaded. */
const previous = ref<string[]>([])
const problems = ref<Problem[]>([])
const blocked = ref<string[]>([])
/** How wide a page shows, in the view's points (its `max-w-[640px]` until laid out). */
const shown = ref(640)
let pending: ReturnType<typeof setTimeout> | undefined
let latest = 0

/** How wide a page shows, in the screen's pixels: what Rust draws it at. */
const width = computed(() => Math.round(shown.value * pixelRatio()))

async function compile(source: string) {
  const run = ++latest
  const out = await Typst.compile(props.engine, source, width.value)
  if (run !== latest) return
  if (out.ok) {
    previous.value = pages.value
    pages.value = out.pages
  }
  problems.value = out.problems
  blocked.value = out.blocked
  emit("compiled", { source, problems: out.problems })
}

watch(
  () => [props.source, width.value] as const,
  ([source]) => {
    clearTimeout(pending)
    pending = setTimeout(() => compile(source), 150)
  },
  { immediate: true },
)
</script>

<template>
  <View class="flex-1 bg-muted">
    <Scroll class="flex-1">
      <View class="items-center gap-4 p-6">
        <View
          v-for="(page, i) in pages"
          class="w-full max-w-[640px] bg-white shadow-md"
          @layout="(e) => i === 0 && (shown = e.bounds.size.width)"
        >
          <!-- A changed page is a new image: until it has loaded, the old one shows (no white flash). -->
          <Image :src="page" :placeholder="previous[i]" :fadeDuration="0" :testID="`page-${i + 1}`" class="w-full" />
        </View>
      </View>
    </Scroll>
    <View v-if="blocked.length" class="border-t border-border bg-background p-3">
      <Text class="text-sm text-muted-foreground">This page asks for {{ blocked.join(", ") }}, which isn't allowed in this workspace.</Text>
    </View>
    <View v-if="problems.length" class="gap-1 border-t border-border bg-background p-3">
      <Text v-for="p in problems" :class="p.error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'">{{ p.message }}</Text>
    </View>
  </View>
</template>
