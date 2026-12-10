<script setup lang="ts">
// The bar under the header when the open page names a font nothing provides
// (main's `MissingFontsNotice.vue`): which families, "Add font…" to the
// Library's Fonts tab, and a dismiss that lasts until the list changes.
import { Text, View } from "nsh"
import { computed, ref } from "vue"
import Button from "../ui/Button.vue"
import { showDialog } from "../dialogs/dialogs"
import { missingFontsNow, refreshLibrary, setLibraryTab } from "./library"

const families = computed(() => missingFontsNow())
/** The list the user dismissed: a different list shows again. */
const dismissed = ref("")
const key = computed(() => families.value.join("\n"))
const shown = computed(() => families.value.length > 0 && dismissed.value !== key.value)
const text = computed(() => {
  const list = families.value.join(", ")
  const few = families.value.length === 1
  return `This page asks for ${list}, which ${few ? "isn't" : "aren't"} available.`
})

function add() {
  setLibraryTab("fonts")
  void refreshLibrary()
  showDialog("library")
}
</script>

<template>
  <View v-if="shown" testID="missing-fonts" class="min-h-10 flex-row items-center gap-3 border-b border-border bg-muted px-4 py-1.5">
    <Text class="min-w-0 flex-1 text-sm text-foreground">{{ text }}</Text>
    <Button testID="missing-fonts-add" label="Add font…" variant="outline" size="sm" @press="add" />
    <Button testID="missing-fonts-dismiss" label="Dismiss" variant="ghost" size="sm" @press="() => (dismissed = key)" />
  </View>
</template>
