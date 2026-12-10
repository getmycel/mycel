<script setup lang="ts">
// A template's first page as a small card (200 : 283, a page's shape): its
// picture while there is one and it loads, otherwise the first letter of its
// name on a quiet fill (no thumbnail, or offline).
import { Image, Text, View } from "nsh"
import { computed, ref } from "vue"

const props = defineProps<{ name: string; src?: string | null; width?: number }>()

const failed = ref(false)
const shown = computed(() => (props.src && !failed.value ? props.src : null))
const letter = computed(() => props.name.slice(0, 1).toUpperCase())
const w = computed(() => props.width ?? 56)
const h = computed(() => Math.round((w.value * 283) / 200))
</script>

<template>
  <View :style="{ width: w, height: h }" class="shrink-0 items-center justify-center overflow-hidden rounded-(--radius-sm) border border-border bg-muted" accessibilityElementsHidden>
    <Image v-if="shown" :src="shown ?? undefined" :style="{ width: w, height: h }" class="object-cover object-top" @error="() => (failed = true)" />
    <Text v-else class="text-lg font-medium text-muted-foreground">{{ letter }}</Text>
  </View>
</template>
