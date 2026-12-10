<script setup lang="ts">
// A card that is one choice among many, with a picture: a template in the
// gallery. A press chooses it; the whole card is the button, named by its
// title and description. The picture is a `Thumbnail` (a page's shape).
import { Text, View } from "nsh"
import { Button } from "nsh/base"
import { WASH } from "./motion"
import { FOCUS } from "./styles"
import Thumbnail from "./Thumbnail.vue"

const props = defineProps<{
  title: string
  /** After the title in muted text (a version). */
  subtitle?: string
  description?: string
  image?: string | null
  disabled?: boolean
  testID?: string
}>()
const emit = defineEmits<{ press: [] }>()
</script>

<template>
  <Button
    :testID="props.testID"
    :disabled="props.disabled"
    :accessibilityLabel="props.title"
    :accessibilityDescription="props.description"
    :class="`w-[168px] items-start gap-1.5 rounded-(--radius) border border-border bg-card p-2 hover:border-primary active:bg-foreground/5 disabled:opacity-60 disabled:hover:border-border ${WASH} ${FOCUS}`"
    @press="emit('press')"
  >
    <Thumbnail :name="props.title" :src="props.image" :width="148" />
    <View class="gap-0.5">
      <Text class="text-sm font-medium text-foreground">{{ props.title }}</Text>
      <Text v-if="props.subtitle" class="text-xs text-muted-foreground">{{ props.subtitle }}</Text>
      <Text v-if="props.description" class="line-clamp-3 text-xs text-muted-foreground">{{ props.description }}</Text>
    </View>
  </Button>
</template>
