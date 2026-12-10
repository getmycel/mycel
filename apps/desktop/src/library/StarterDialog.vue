<script setup lang="ts">
// "Which template?": a template package with several starters (a thesis and a
// long report from one package, say) asks which to begin with. Create page
// answers with the chosen one; Cancel and Escape with none.
import { Text } from "nsh"
import { computed, ref, watch } from "vue"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import RadioList from "../ui/RadioList.vue"
import type { RadioOption } from "../ui/types"
import { answerStarter, starterQuestion } from "./newFromTemplate"

const asked = computed(() => starterQuestion())
const open = computed(() => asked.value !== null)
const spec = computed(() => asked.value?.spec ?? "")
const options = computed<RadioOption[]>(() =>
  (asked.value?.starters ?? []).map((s) => ({ value: s.entrypoint, label: s.name, detail: s.entrypoint })),
)
const count = computed(() => asked.value?.starters.length ?? 0)
const chosen = ref("")

// The first starter is chosen each time a question comes.
watch(asked, (question) => {
  chosen.value = question?.starters[0]?.entrypoint ?? ""
})
</script>

<template>
  <Dialog testID="starter" :open="open" title="Which template?" @update:open="(o) => !o && answerStarter(null)">
    <Text class="mb-2 text-sm text-muted-foreground">{{ `${spec} has ${count} templates.` }}</Text>
    <RadioList testID="starter-list" :options="options" v-model="chosen" accessibilityLabel="Template" />
    <template #footer>
      <Button testID="starter-cancel" label="Cancel" variant="outline" @press="() => answerStarter(null)" />
      <Button testID="starter-create" label="Create page" variant="primary" @press="() => answerStarter(chosen)" />
    </template>
  </Dialog>
</template>
