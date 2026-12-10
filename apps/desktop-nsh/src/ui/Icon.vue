<script setup lang="ts">
// An icon of Mycel's set (`icons.ts`), tinted with a theme token, so it follows
// every theme. Decorative: the control around it carries the accessible name.
import { Image, token } from "nsh"
import { computed } from "vue"
import { iconUri, type IconName } from "./icons"
import type { IconTone, Size } from "./styles"

const props = withDefaults(defineProps<{ name: IconName; size?: Size; tone?: IconTone }>(), {
  size: "md",
  tone: "foreground",
})

const src = computed(() => iconUri(props.name))
/** sm 14pt, md 16pt: one step under the label beside it. */
/** The tone as a colour: `token` gives a string for colour roles. */
const tint = computed(() => ({ tintColor: String(token(props.tone ?? "foreground")) }))
const sizeClass = computed(() => (props.size === "sm" ? "size-3.5" : "size-4"))
</script>

<template>
  <Image :src="src" :class="sizeClass" :style="tint" :fadeDuration="0" accessibilityElementsHidden />
</template>
