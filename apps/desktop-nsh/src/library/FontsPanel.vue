<script setup lang="ts">
// The Library's Fonts tab: font files added once and available to every page (a
// university template's house font, say). Lists the families the open page asks
// for that no font provides, so it is clear what to add.
import { Text, View } from "nsh"
import { computed, ref } from "vue"
import { isNotNative } from "../native/not-native"
import Button from "../ui/Button.vue"
import { libraryFontsNow, libraryUnavailable, missingFontsNow, removeFont, uploadFonts, type Status } from "./library"
import { pickFiles } from "./pick"

const fonts = computed(() => libraryFontsNow())
const missing = computed(() => missingFontsNow())
const unavailable = computed(() => libraryUnavailable())
const status = ref<Status | null>(null)
const busy = ref(false)

const wording = (families: readonly string[]) => ({
  list: families.join(", "),
  verb: families.length === 1 ? "isn't" : "aren't",
  pronoun: families.length === 1 ? "it" : "them",
})
const missingText = computed(() => {
  const w = wording(missing.value)
  return `This page asks for ${w.list}, which ${w.verb} available. Add the font files to use ${w.pronoun}.`
})

async function add() {
  busy.value = true
  try {
    const files = await pickFiles("Fonts", ["ttf", "otf", "ttc", "otc"], true)
    if (files.length === 0) return
    status.value = { text: await uploadFonts(files), error: false }
  } catch (error) {
    const reason = isNotNative(error) ? "adding fonts isn't available yet" : error instanceof Error ? error.message : String(error)
    status.value = { text: `Couldn't add the fonts: ${reason}`, error: true }
  } finally {
    busy.value = false
  }
}

async function remove(key: string, fileName: string) {
  try {
    await removeFont(key)
    status.value = { text: `Removed ${fileName}. Pages stop using it after the app restarts.`, error: false }
  } catch (error) {
    status.value = { text: `Couldn't remove ${fileName}: ${error instanceof Error ? error.message : String(error)}`, error: true }
  }
}
</script>

<template>
  <View class="gap-3">
    <Text class="text-sm text-muted-foreground">Font files you add here (.ttf, .otf) can be used by every page, for example a template's house font.</Text>
    <Text v-if="missing.length" testID="fonts-missing" class="text-sm text-warn">{{ missingText }}</Text>

    <Text v-if="fonts.length === 0" testID="fonts-empty" class="py-6 text-center text-sm text-muted-foreground">
      {{ unavailable ? "The library isn't available yet." : "No fonts added yet." }}
    </Text>
    <View v-else class="gap-1">
      <View v-for="font in fonts" :key="font.key" :testID="`font:${font.fileName}`" class="h-9 flex-row items-center justify-between gap-3 rounded-(--radius-sm) px-1 hover:bg-foreground/5">
        <Text class="min-w-0 flex-1 font-mono text-sm text-foreground">{{ font.fileName }}</Text>
        <Button :testID="`remove-font:${font.fileName}`" label="Remove" :tooltip="`Remove ${font.fileName}`" variant="outline" size="sm" @press="() => remove(font.key, font.fileName)" />
      </View>
    </View>

    <Text v-if="status" testID="fonts-status" :class="`text-sm ${status?.error ? 'text-destructive' : 'text-muted-foreground'}`">{{ status?.text }}</Text>
    <View class="flex-row justify-end">
      <Button testID="add-fonts" label="Add fonts…" variant="primary" :disabled="busy" @press="add" />
    </View>
  </View>
</template>
