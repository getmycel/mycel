<script setup lang="ts">
// The question `prompt.ts` is asking now: a title, the message, and the
// buttons (Cancel first, the alternative, the main action last, named with its
// verb). The keyboard focus starts on the dialog's heading, so the main action
// is never what Return acts on first; Escape and a press outside cancel.
import { Text } from "nsh"
import { computed } from "vue"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import { answerPrompt, currentPrompt } from "./prompt"

const prompt = computed(() => currentPrompt())
const open = computed(() => prompt.value !== undefined)
const title = computed(() => prompt.value?.title ?? "")
const message = computed(() => prompt.value?.message ?? "")
const ok = computed(() => prompt.value?.ok ?? "")
const cancel = computed(() => prompt.value?.cancel ?? "")
const alternative = computed(() => prompt.value?.alternative ?? "")
const danger = computed(() => prompt.value?.danger ?? false)
</script>

<template>
  <Dialog testID="prompt" :open="open" :title="title" @update:open="(o) => !o && answerPrompt('cancel')">
    <Text class="text-sm text-foreground">{{ message }}</Text>
    <template #footer>
      <Button v-if="cancel" testID="prompt-cancel" :label="cancel" variant="outline" @press="() => answerPrompt('cancel')" />
      <Button v-if="alternative" testID="prompt-alternative" :label="alternative" variant="outline" @press="() => answerPrompt('alternative')" />
      <Button testID="prompt-ok" :label="ok" :variant="danger ? 'danger' : 'primary'" @press="() => answerPrompt('confirm')" />
    </template>
  </Dialog>
</template>
