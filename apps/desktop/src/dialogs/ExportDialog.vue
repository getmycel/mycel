<script setup lang="ts">
// One "Export…" for the page: the format is chosen here instead of in four menu
// items. The dialog opens on the format used last and remembers the new choice.
import { computed, ref, watch } from "vue"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import RadioList from "../ui/RadioList.vue"
import type { RadioOption } from "../ui/types"
import { run } from "../shell/commands"
import { hideDialog, isDialogOpen } from "./dialogs"
import { FORMATS, lastFormat, rememberFormat, type ExportFormat } from "./exports"

const open = computed(() => isDialogOpen("export"))
const chosen = ref<string>("export-pdf")
const options: RadioOption[] = FORMATS.map((f) => ({ value: f.id, label: f.label, detail: f.detail }))

// Each opening starts on the last format.
watch(open, (now) => {
  if (now) chosen.value = lastFormat()
})

function exportNow() {
  const format = chosen.value as ExportFormat
  void rememberFormat(format)
  hideDialog("export")
  run(format)
}
</script>

<template>
  <Dialog testID="export" :open="open" title="Export" size="md" @update:open="(o) => !o && hideDialog('export')">
    <RadioList testID="export-format" :options="options" v-model="chosen" accessibilityLabel="Format" />
    <template #footer>
      <Button testID="export-cancel" label="Cancel" variant="outline" @press="() => hideDialog('export')" />
      <Button testID="export-go" label="Export" variant="primary" @press="exportNow" />
    </template>
  </Dialog>
</template>
