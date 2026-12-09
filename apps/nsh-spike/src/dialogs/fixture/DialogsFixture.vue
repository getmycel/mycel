<script setup lang="ts">
// The dialogs host with what the window gives it faked: two pages for the
// palette, an unsaved document for the guard and a document to export. The
// page the palette opened and the guard's answer are shown for the test.
import { Text, View } from "nsh"
import { ref } from "vue"
import { compile } from "../../native/engine"
import { run, startCommands } from "../../shell/commands"
import Button from "../../ui/Button.vue"
import DialogHost from "../DialogHost.vue"
import { closeWindow } from "../windowCommands"
import { useExportTarget } from "../exports"
import { usePaletteSource } from "../palette"
import { notify } from "../toasts"
import { useUnsavedGuard } from "../unsaved"

startCommands()

const SOURCE = "= Thesis\n\nHello world."
// What the export acts on is a compiled document (PDF and HTML are the last compile's).
void compile(1, SOURCE, 300)

const opened = ref("nothing opened")
usePaletteSource(
  () => [
    { id: "p1", title: "Thesis intro", location: "Drafts" },
    { id: "p2", title: "Shopping list" },
  ],
  (id) => (opened.value = `opened ${id}`),
)
useUnsavedGuard(() => ["Thesis"])
useExportTarget({
  engineId: () => 1,
  title: () => "Thesis",
  source: () => SOURCE,
  from: () => null,
})
</script>

<template>
  <View class="flex-1 bg-background p-4">
    <Text testID="opened" class="text-sm text-foreground">{{ opened }}</Text>
    <Button testID="toast" label="Toast" @press="() => notify('Exported PDF')" />
    <Button testID="export" label="Export…" @press="() => run('export')" />
    <Button testID="close" label="Close window" @press="() => void closeWindow()" />
    <DialogHost />
  </View>
</template>
