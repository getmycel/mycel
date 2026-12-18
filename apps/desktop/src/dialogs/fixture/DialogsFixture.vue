<script setup lang="ts">
// The dialogs host with what the window gives it faked: two pages for the
// palette, an unsaved document for the guard and a document to export. The
// page the palette opened and the guard's answer are shown for the test.
import { Text, View } from "nsh"
import { currentWindow } from "nsh/desktop"
import { ref } from "vue"
import { compile } from "../../native/engine"
import { run, startCommands } from "../../shell/commands"
import Button from "../../ui/Button.vue"
import DialogHost from "../DialogHost.vue"
import { closeWindow } from "../windowCommands"
import { canExport, exportAs, useExportTarget } from "../exports"
import { usePaletteSource } from "../palette"
import { notify } from "../toasts"
import { useUnsavedGuard } from "../unsaved"

startCommands()
// Read while rendering: a press's handler can't ask which window it is in.
const own = currentWindow()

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
// The window shows no document while `shown` is off (no page open): Export is off.
const shown = ref(true)
useExportTarget({
  engineId: () => 1,
  title: () => "Thesis",
  source: () => SOURCE,
  from: () => null,
  shows: () => shown.value,
})
// The same document with files: its Typst export is a .zip.
const bytes = (text: string) => new TextEncoder().encode(text)
const exportWithFiles = () =>
  void exportAs("export-typst", {
    engineId: () => 1,
    title: () => "Thesis",
    source: () => SOURCE,
    from: () => null,
    files: async () => [
      { path: "refs.bib", data: bytes("@book{a}") },
      { path: "img/pic.png", data: new Uint8Array([137, 80, 78, 71]) },
      { path: "main.typ", data: bytes("not the document") },
    ],
  })
</script>

<template>
  <View class="flex-1 bg-background p-4">
    <Text testID="opened" class="text-sm text-foreground">{{ opened }}</Text>
    <Button testID="toast" label="Toast" @press="() => notify('Exported PDF')" />
    <Button testID="toast-error" label="Error toast" @press="() => notify('Export failed', true)" />
    <Button testID="export" label="Export…" @press="() => run('export')" />
    <Button testID="hide-document" label="Show no document" @press="() => (shown = false)" />
    <Text testID="can-export" class="text-sm text-foreground">{{ canExport() ? "can export" : "nothing to export" }}</Text>
    <Button testID="export-zip" label="Export with files" @press="exportWithFiles" />
    <Button testID="close" label="Close window" @press="() => void closeWindow(own)" />
    <DialogHost />
  </View>
</template>
