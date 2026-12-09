<script setup lang="ts">
// A short state beside what it describes: "Read-only", "2 errors", "Offline".
// Neutral by default; a status tone only for that status. Never color alone:
// the label says it, the icon backs it up.
import { Text, View } from "nsh"
import { computed } from "vue"
import Icon from "./Icon.vue"
import type { IconName } from "./icons"
import { WASH } from "./motion"
import { FOCUS, type IconTone } from "./styles"

type Tone = "neutral" | "accent" | "warn" | "danger"

const props = withDefaults(defineProps<{ label: string; tone?: Tone; icon?: IconName; testID?: string; pressable?: boolean }>(), {
  tone: "neutral",
})

const FRAME: Record<Tone, string> = {
  neutral: "border-border",
  accent: "border-primary/50",
  warn: "border-warn/60",
  danger: "border-destructive/60",
}
const TEXT: Record<Tone, string> = {
  neutral: "text-muted-foreground",
  accent: "text-primary",
  warn: "text-warn",
  danger: "text-destructive",
}
const ICON: Record<Tone, IconTone> = {
  neutral: "muted-foreground",
  accent: "primary",
  warn: "warn",
  danger: "destructive",
}

const emit = defineEmits<{ press: [] }>()
const icon = computed<IconName>(() => props.icon ?? "page")
</script>

<template>
  <View
    :testID="props.testID"
    :class="`h-5 flex-row items-center gap-1 rounded-full border px-2 ${FRAME[props.tone ?? 'neutral']}${props.pressable ? ` ${WASH} ${FOCUS} hover:bg-foreground/6 active:bg-foreground/12` : ''}`"
    :accessibilityLabel="props.label"
    :focusable="props.pressable"
    :role="props.pressable ? 'button' : undefined"
    @press="() => props.pressable && emit('press')"
  >
    <Icon v-if="props.icon" :name="icon" size="sm" :tone="ICON[props.tone ?? 'neutral']" />
    <Text :class="`text-xs font-medium ${TEXT[props.tone ?? 'neutral']}`">{{ props.label }}</Text>
  </View>
</template>
