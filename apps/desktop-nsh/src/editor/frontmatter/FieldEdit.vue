<script setup lang="ts">
// One front-matter field edited as plain text (`text`: a labelled field) or as
// code (`code`: a code field, for several lines). It writes 400 ms after typing
// stops and at once when it goes away, and shows another change of its value
// (undo, the options dialog) when one comes.
import { Text, View } from "nsh"
import { onUnmounted, ref, watch } from "vue"
import CodeEditor from "../../ui/CodeEditor.vue"
import TextField from "../../ui/TextField.vue"
import { debounced } from "./content"

const props = defineProps<{
  label: string
  /** The value shown; its own from then on, until it changes from outside. */
  value: string
  mode: "text" | "code"
  /** Under a text field. */
  help?: string
  testID?: string
}>()
const emit = defineEmits<{ change: [value: string] }>()

const draft = ref(props.value)
/** The value last shown or written. */
let current = props.value
/** Remounts the code field when the value changes from outside (it keeps its text otherwise). */
const epoch = ref(0)

const commit = debounced(() => {
  if (draft.value === current) return
  current = draft.value
  emit("change", draft.value)
}, 400)

function typed(value: string) {
  draft.value = value
  commit.schedule()
}

watch(
  () => props.value,
  (value) => {
    if (value === current) return
    current = value
    draft.value = value
    epoch.value++
  },
)
onUnmounted(() => commit.flush())
</script>

<template>
  <TextField v-if="props.mode === 'text'" :testID="props.testID" :label="props.label" :help="props.help" :modelValue="draft" @update:modelValue="typed" />
  <View v-else class="gap-1.5">
    <Text class="text-sm font-medium text-foreground">{{ props.label }}</Text>
    <template v-for="n in [epoch]" :key="n">
      <CodeEditor :testID="props.testID" :initial="props.value" :accessibilityLabel="props.label" variant="field" :maxRows="8" @change="typed" />
    </template>
  </View>
</template>
