<script setup lang="ts">
// How an atom holding Typst shows in the editor: math, a call without a body
// (`functionCall`), an image (its path), and the Typst the block model can't express (`rawTypst`,
// `rawInline`). Its source, in a monospace chip; inline atoms sit in the
// text, block ones take a line. Selected, it is an input of its source:
// each edit is a change of the node's attributes (one undo step each, as the
// web app's source view), and Return or Escape gives the editor the keyboard.
import { Text, View } from "nsh"
import { Input, type RichNodeViewProps } from "nsh/base"
import { Typst } from "mycel-native"
import { computed, ref, watch } from "vue"
import SourceField from "../source/SourceField.vue"
import { refsById } from "./refs/registry"
import ReferenceChip from "./refs/ReferenceChip.vue"

const props = defineProps<RichNodeViewProps>()

type Arg = { name?: string | null; value: string }
type Attrs = { src?: string; source?: string; name?: string; args?: Arg[] }

const inline = computed(() => props.node.type === "mathInline" || props.node.type === "rawInline")
const multiline = computed(() => props.node.type === "mathBlock" || props.node.type === "rawTypst")
const math = computed(() => props.node.type === "mathBlock" || props.node.type === "mathInline")

/** The source the input edits: math without its `$`, a call as written. */
const source = computed(() => {
  const attrs = props.node.attrs as Attrs
  switch (props.node.type) {
    case "mathBlock":
    case "mathInline":
    case "image":
      return attrs.src ?? ""
    case "functionCall": {
      const args = (attrs.args ?? []).map((a) => (a.name ? `${a.name}: ${a.value}` : a.value))
      return `#${attrs.name ?? ""}(${args.join(", ")})`
    }
    default:
      return attrs.source ?? ""
  }
})

/** What the chip shows. */
const shown = computed(() => {
  switch (props.node.type) {
    case "mathBlock": return `$ ${source.value} $`
    case "mathInline": return `$${source.value}$`
    case "image": return `🖼 ${source.value}`
    default: return source.value
  }
})

/** A `@key` reference: shown as what it points at (`refs/`), until it is selected for editing. */
/** The references the editor was set up with (`extras.ts` puts them in this atom's options). */
const refs = () => refsById(props.extension.options.refsId)
const reference = computed(() => (props.node.type === "rawInline" ? refs()?.resolve(source.value) : undefined))
const chip = computed(() => reference.value !== undefined && !props.selected)

const draft = ref("")
/** Whether the draft is a call the block model reads as one (a call only). */
const invalid = ref(false)

watch(
  () => props.selected,
  (selected) => {
    if (selected) {
      draft.value = source.value
      invalid.value = false
    }
  },
  { immediate: true },
)

/** The draft, as the node's attributes. */
function apply(text: string) {
  if (text === source.value) return
  switch (props.node.type) {
    case "mathBlock":
    case "mathInline":
    case "image":
      props.updateAttributes({ src: text })
      return
    case "functionCall": {
      const doc = JSON.parse(Typst.toBlocks(text)) as { content?: { type: string; attrs?: Attrs }[] }
      const call = doc.content?.length === 1 ? doc.content[0] : undefined
      invalid.value = call?.type !== "functionCall"
      if (call?.type === "functionCall") props.updateAttributes({ name: call.attrs?.name, args: call.attrs?.args })
      return
    }
    default:
      props.updateAttributes({ source: text })
  }
}

watch(draft, apply)

function done() {
  props.editor.focus()
}
</script>

<template>
  <View :class="chip ? '' : [
    'rounded border bg-muted',
    inline ? 'px-1' : 'my-1 px-3 py-2',
    props.selected ? (invalid ? 'border-destructive' : 'border-primary') : 'border-transparent',
  ]">
    <!-- A block's source: a code field with Typst's highlighting (src/source/SourceField.vue). -->
    <SourceField
      v-if="props.selected && !inline"
      :initial="source"
      :label="math ? 'Math source' : 'Typst source'"
      :math="math"
      :singleLine="!multiline"
      @change="(text) => (draft = text)"
      @done="done"
    />
    <Input
      v-else-if="props.selected"
      v-model="draft"
      :multiline="multiline"
      autoFocus
      class="font-mono text-sm text-foreground"
      @submit="done"
      @keyPress="(e) => e.key === 'Escape' && done()"
    />
    <ReferenceChip v-else-if="reference" :reference="reference!" @jump="(path) => refs()?.jump(path)" />
    <Text v-else class="font-mono text-sm text-foreground">{{ shown }}</Text>
  </View>
</template>
