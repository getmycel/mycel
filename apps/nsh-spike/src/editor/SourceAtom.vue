<script setup lang="ts">
// How an atom holding Typst shows in the editor: math, a call without a body
// (`functionCall`), an image (its path), and the Typst the block model can't
// express (`rawTypst`, `rawInline`). Its source, in a monospace chip; inline
// atoms sit in the text, block ones take a line.
//
// As main's source view (`core/packages/editor/src/source-view.ts`): a press
// on the chip, or Enter while the atom is selected, opens its source in a
// field. Each edit is a change of the node's attributes (one undo step each),
// so what shows follows the typing. Escape cancels back to the source it
// opened with and selects the atom again; Ctrl/⌘+Enter finishes (Enter too
// in a one-line field) and moves the caret on: after an inline atom, into an
// empty line below a block. Backspace or Delete in the empty field removes
// the atom; the field losing the keyboard keeps what was typed.
import { Text, View } from "nsh"
import { Input, command, setNodeSelection, type RichNodeViewProps } from "nsh/base"
import { Typst } from "mycel-native"
import { computed, ref, watch } from "vue"
import SourceField from "../source/SourceField.vue"
import { openRequest } from "./sourceOpen"
import { replaceStep } from "./typing"
import { refsById } from "./refs/registry"
import ReferenceChip from "./refs/ReferenceChip.vue"

const props = defineProps<RichNodeViewProps>()

type Arg = { name?: string | null; value: string }
type Attrs = { src?: string; source?: string; name?: string; args?: Arg[] }

const inline = computed(() => props.node.type === "mathInline" || props.node.type === "rawInline")
const multiline = computed(() => props.node.type === "mathBlock" || props.node.type === "rawTypst")
const math = computed(() => props.node.type === "mathBlock" || props.node.type === "mathInline")

/** The source the field edits: math without its `$`, a call as written. */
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
    case "image": return `Image: ${source.value}`
    default: return source.value
  }
})

/** The field is open. */
const editing = ref(false)
/** The source when the field opened, which Escape puts back. */
const original = ref("")
/** A `@key` reference: shown as what it points at (`refs/`), until its field opens. */
/** The references the editor was set up with (`extras.ts` puts them in this atom's options). */
const refs = () => refsById(props.extension.options.refsId)
const reference = computed(() => (props.node.type === "rawInline" ? refs()?.resolve(source.value) : undefined))
const chip = computed(() => reference.value !== undefined && !editing.value)

const draft = ref("")
/** Whether the draft is a call the block model reads as one (a call only). */
const invalid = ref(false)

function open() {
  if (!props.editor.isEditable) return
  original.value = source.value
  draft.value = source.value
  invalid.value = false
  editing.value = true
}

/** Enter on this atom while it is selected (`sourceOpen.ts`). */
watch(openRequest, (request) => {
  if (request && !editing.value && props.selected && props.editor.isFocused && request.pos === props.getPos()) open()
})

/** A press on the chip: the atom selected, its field open. */
function pressed() {
  const pos = props.getPos()
  if (pos === null || pos === undefined) return
  props.editor.run(setNodeSelection(pos))
  open()
}

// The selection went elsewhere (a click in the text): the field closes, keeping what was typed.
watch(
  () => props.selected,
  (selected) => {
    if (!selected) editing.value = false
  },
)

/** `text`, as the node's attributes. */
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

watch(draft, (text) => {
  if (editing.value) apply(text)
})

/** Escape: the source it opened with, the atom selected again. */
function cancel() {
  if (!editing.value) return
  editing.value = false
  apply(original.value)
  const pos = props.getPos()
  if (pos !== null && pos !== undefined) props.editor.run(setNodeSelection(pos))
  props.editor.focus()
}

/** Ctrl/⌘+Enter: done, the caret after the atom (an empty inline atom goes). */
function finish() {
  if (!editing.value) return
  editing.value = false
  const pos = props.getPos()
  if (pos === null || pos === undefined) return
  const after = pos + 1
  if (inline.value) {
    if (!draft.value.trim()) props.editor.dispatch({ steps: [replaceStep(pos, after, [])], selection: { type: "text", anchor: pos, head: pos } })
    else props.editor.dispatch({ steps: [], selection: { type: "text", anchor: after, head: after } })
  } else {
    // Into the empty line below, made when there is none (so finishing again doesn't add lines).
    const next = after < nodeEnd() ? props.editor.nodeAt(after) : null
    const empty = next?.type === "paragraph" && !(next.content ?? []).length
    props.editor.dispatch({
      steps: empty ? [] : [replaceStep(after, after, [{ type: "paragraph" }])],
      selection: { type: "text", anchor: after + 1, head: after + 1 },
    })
  }
  props.editor.focus()
}

/** The end of the atom's parent, past which nothing follows it. */
function nodeEnd(): number {
  const pos = props.getPos() ?? 0
  return (props.editor.resolve(pos) as { end?: number }).end ?? pos + 1
}

/** Backspace or Delete in the empty field: the atom goes, the caret where the key points. */
function remove() {
  if (!editing.value) return
  editing.value = false
  const pos = props.getPos()
  if (pos === null || pos === undefined) return
  props.editor.run(setNodeSelection(pos))
  props.editor.run(command("deleteSelection"))
  props.editor.focus()
}

/** The field lost the keyboard: what was typed stays (it is in the document already). */
function blurred() {
  editing.value = false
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
      v-if="editing && !inline"
      :initial="original"
      :label="math ? 'Math source' : 'Typst source'"
      :math="math"
      :singleLine="!multiline"
      @change="(text) => (draft = text)"
      @finish="finish"
      @cancel="cancel"
      @remove="remove"
      @blur="blurred"
    />
    <Input
      v-else-if="editing"
      v-model="draft"
      autoFocus
      :accessibilityLabel="math ? 'Math source' : 'Typst source'"
      class="font-mono text-sm text-foreground"
      @submit="finish"
      @blur="blurred"
      @keyPress="(e) => (e.key === 'Escape' ? cancel() : e.key === 'Backspace' && draft === '' ? remove() : undefined)"
    />
    <ReferenceChip v-else-if="reference" :reference="reference!" @jump="(path) => refs()?.jump(path)" @edit="pressed" />
    <View v-else role="button" :accessibilityLabel="`Edit ${shown}`" @press="pressed">
      <Text class="font-mono text-sm text-foreground">{{ shown }}</Text>
    </View>
  </View>
</template>
