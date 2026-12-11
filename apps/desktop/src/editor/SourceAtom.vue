<script setup lang="ts">
// How an atom holding Typst shows in the editor: math, a call without a body
// (`functionCall`), an image (its picture from the page's files, else its path),
// and the Typst the block model can't express (`rawTypst`, `rawInline`). Its
// source, in a monospace chip; inline
// atoms sit in the text, block ones take a line.
//
// As main's source view (`core/packages/editor/src/source-view.ts`): a press
// on the chip, or Enter while the atom is selected, opens its source in a
// field; a new empty atom opens it at once. Each edit of a block's field is a change of the node's attributes
// (one undo step each), so what shows follows the typing. An inline atom's
// field writes once, as it closes: a change of an inline node lays its line
// out again, which takes the keyboard from the field (it closed after the
// first key). Escape cancels back to the source it
// opened with and selects the atom again; Ctrl/⌘+Enter finishes (Enter too
// in a one-line field) and moves the caret on: after an inline atom, into an
// empty line below a block. Backspace or Delete in the empty field removes
// the atom; the field losing the keyboard keeps what was typed.
//
// A math, raw Typst or call block shows what the page drew of it (main's
// `block-render.ts`): its crops of the last compile (`looks.ts`), with a rule in
// the margin and, on hover, a tag that says it opens as Typst. A new look
// replaces the old one only once it is for this node's source, and the old
// image stays as the new one's placeholder, so a swap draws no blank frame.
// A raw block that draws nothing reads as its comment or "Uses …"; the
// compile's problems in the block show under it.
import { Image, Text, View, keymap } from "nsh"
import { Input, command, setNodeSelection, type RichNodeJSON, type RichNodeViewProps } from "nsh/base"
import { Typst } from "mycel-native"
import { computed, onUnmounted, ref, shallowRef, watch } from "vue"
import SourceField from "../source/SourceField.vue"
import { openRequest, requestOpen, takeOpenRequest } from "./sourceOpen"
import { isTableCall, rawConversion, tableConversion } from "./asSource"
import { replaceStep } from "./typing"
import { contextOf } from "./editorContext"
import { atomSource, rawDisplay, type BlockCrop, type BlockLook, type BlockProblem } from "./looks"
import { RENDER_PT } from "./oneColumn"
import { WASH } from "../ui/motion"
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

// ---- An image's picture ----------------------------------------------------------
// Its `src` is a path among the page's files: the editor's context reads it as
// a `data:` URL (`images/imageFiles.ts`), again when the page's files change.

const isImage = computed(() => props.node.type === "image")
/** The picture to show; `undefined` while it is asked for or when there is none. */
const picture = shallowRef<string | undefined>()
/** The picture was asked for and isn't there. */
const missing = ref(false)
/** Its size in pixels, once drawn. */
const natural = shallowRef<{ width: number; height: number } | null>(null)
let asked = 0
watch(
  () => [isImage.value ? source.value : null, contextOf(props)?.files.value ?? 0] as const,
  async ([src]) => {
    if (src === null) return
    const ask = ++asked
    const resolve = contextOf(props)?.resolveImage
    const url = resolve ? await resolve(src) : /^(?:https?:|data:)/i.test(src) ? src : undefined
    if (ask !== asked) return
    if (url !== picture.value) natural.value = null
    picture.value = url
    missing.value = url === undefined
  },
  { immediate: true },
)
/** The block's `width` (Typst: `50%`, `4cm`): a share of the column when it is a percentage. */
const widthShare = computed(() => {
  const found = /^\s*(\d+(?:\.\d+)?)\s*%\s*$/.exec(String((props.node.attrs as { width?: unknown }).width ?? ""))
  return found ? Math.min(Number(found[1]) / 100, 1) : null
})

/** What the chip shows. */
const shown = computed(() => {
  switch (props.node.type) {
    case "mathBlock": return `$ ${source.value} $`
    case "mathInline": return `$${source.value}$`
    case "image":
      if (!missing.value) return `Image: ${source.value}`
      return source.value ? `Image not found: ${source.value}` : "Empty image"
    default: return source.value
  }
})

/** The field is open. */
const editing = ref(false)
/** The source when the field opened, which Escape puts back. */
const original = ref("")
/** A `@key` reference: shown as what it points at (`refs/`), until its field opens. */
/** The references of this atom's editor (`editorContext.ts`). */
const refs = () => contextOf(props)?.refs
const reference = computed(() => (props.node.type === "rawInline" ? refs()?.resolve(source.value) : undefined))
const chip = computed(() => reference.value !== undefined && !editing.value)

const draft = ref("")
/** Whether the draft is a call the block model reads as one (a call only). */
const invalid = ref(false)

// ---- What the page drew --------------------------------------------------------

/** The look shown: the last one made for this node's source. */
const look = shallowRef<BlockLook | null>(null)
/** The look before it, whose images stand in while the new ones load. */
const before = shallowRef<BlockLook | null>(null)
const problems = shallowRef<readonly BlockProblem[]>([])
/** The last compile's look at this place, whatever source it was for: what a call just turned into raw Typst drew. */
const atPlace = shallowRef<BlockLook | null>(null)
/** Whether `typst`, a block's text in the compiled source (its label after it), is this raw block's `own` source. */
function sameTypst(typst: string, own: string): boolean {
  const label = (props.node.attrs as { label?: unknown } | null)?.label
  const text = typst.trim()
  if (text === own.trim()) return true
  // The label is kept with its brackets (`<fig-a>`).
  if (typeof label !== "string" || !label) return false
  const bracketed = label.startsWith("<") ? label : `<${label}>`
  return text === `${own.trim()} ${bracketed}`
}
watch(
  () => [contextOf(props)?.looks.value, atomSource(props.node)] as const,
  ([looks, own]) => {
    const pos = props.getPos()
    if (!looks || pos === null || pos === undefined) return
    const found = looks.blocks.get(pos)
    atPlace.value = found ?? null
    // Its own look, or (raw Typst) the look of a block that compiled to the same Typst: a call it was opened from.
    const mine = found && (found.source === own || (props.node.type === "rawTypst" && found.typst !== undefined && sameTypst(found.typst, own)))
    if (found && mine && found !== look.value) {
      before.value = look.value
      look.value = found
    }
    problems.value = looks.problems.get(pos)?.list ?? []
  },
  { immediate: true },
)
/** The crops to show, while the field is closed. */
const crops = computed(() => (!editing.value && look.value?.crops.length ? look.value.crops : null))
/** While a block's field is open, the render stays above it, to look at (main's source view): the latest one, live as it compiles. */
const editCrops = computed(() => {
  if (!editing.value || inline.value) return null
  const shown = look.value ?? atPlace.value
  return shown?.crops.length ? shown.crops : null
})
/** A raw block that draws nothing: how it reads. */
const note = computed(() => (props.node.type === "rawTypst" && !crops.value ? rawDisplay(source.value) : undefined))
const noteClass = computed(() => (note.value?.kind === "import" ? "text-sm text-muted-foreground" : "text-sm italic text-muted-foreground"))
const failing = computed(() => problems.value.some((p) => p.severity === "error"))
/** The atom's width, which a crop fits into. */
const room = ref(0)
/** Points to pixels a crop shows at: main's `RENDER_PT` at the editor zoom, narrower when the column is. */
const renderScale = () => RENDER_PT * (contextOf(props)?.zoom.value ?? 1)
const scale = (crop: BlockCrop) => (room.value > 0 ? Math.min(renderScale(), room.value / crop.width) : renderScale())
/** A crop's box, and its page placed so that box shows the crop. */
const cropBox = (crop: BlockCrop) => ({ width: crop.width * scale(crop), height: crop.height * scale(crop) })
const pageBox = (crop: BlockCrop) => {
  const k = scale(crop)
  return { left: -crop.x * k, top: -crop.y * k, width: crop.page.width * k, height: crop.page.height * k }
}

/** The picture's box: its natural width (or its share of the column) at most the column, at its own aspect. */
const pictureBox = computed(() => {
  const size = natural.value
  const column = Math.max(room.value, 1)
  const width = widthShare.value !== null ? column * widthShare.value : Math.min(size?.width ?? column, column)
  return size && size.width > 0 ? { width, height: (width * size.height) / size.width } : { width, height: width * 0.5 }
})
/** The picture shows (while its field is closed). */
const showsPicture = computed(() => isImage.value && !editing.value && picture.value !== undefined)

/** The frame around what shows. */
const frame = computed(() => {
  if (chip.value) return ""
  if (showsPicture.value) return ["my-1 rounded border", props.selected ? "border-primary" : "border-transparent"]
  if (crops.value) {
    const rule = props.selected ? "border-primary" : failing.value ? "border-destructive" : "border-border hover:border-primary"
    return `group relative my-1 border-l-2 pl-3 ${rule} ${WASH}`
  }
  const border = props.selected ? (invalid.value ? "border-destructive" : "border-primary") : failing.value ? "border-destructive" : "border-transparent"
  return ["rounded border bg-muted", inline.value ? "px-1" : "my-1 px-3 py-2", border]
})


function open() {
  if (!props.editor.isEditable) return
  original.value = source.value
  draft.value = source.value
  invalid.value = false
  editing.value = true
}

/**
 * Enter on this atom while it is selected (`sourceOpen.ts`), or a press on
 * the call this atom replaced: at once, as the request may come before this
 * view exists.
 */
watch(
  openRequest,
  (request) => {
    if (!request || editing.value || request.pos !== props.getPos()) return
    // A pressed request is for the raw block that replaced a call, never for that call.
    if (request.pressed ? props.node.type === "functionCall" : !(props.selected && props.editor.isFocused)) return
    takeOpenRequest()
    if (request.pressed) open()
    else edit()
  },
  { immediate: true },
)

/**
 * A press on the chip or the render, or Enter on the atom: its field open. A
 * `#table(..)` the table block holds opens as that table instead; any other
 * call becomes raw Typst first (main's `editAsSource`), so its field takes
 * any Typst and the call's render stays above it.
 */
function edit() {
  const pos = props.getPos()
  if (pos === null || pos === undefined) return
  const node = props.node as RichNodeJSON
  const call = node.type === "functionCall" || (node.type === "rawTypst" && isTableCall(source.value))
  if (call && props.editor.isEditable) {
    const table = tableConversion(pos, node, source.value, Typst.toBlocks)
    if (table) {
      props.editor.dispatch(table)
      props.editor.focus()
      return
    }
    if (node.type === "functionCall") {
      props.editor.dispatch(rawConversion(pos, node, source.value))
      requestOpen(pos, true)
      return
    }
  }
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
  if (editing.value && !inline.value) apply(text)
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
    else {
      apply(draft.value)
      props.editor.dispatch({ steps: [], selection: { type: "text", anchor: after, head: after } })
    }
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

/** The field lost the keyboard: what was typed stays (a block's is in the document already, an inline one's goes in now). */
function blurred() {
  if (editing.value && inline.value) apply(draft.value)
  editing.value = false
}

// An inline field's Escape: an Input's `onKeyPress` reports typed text,
// Backspace and Enter only, so Escape is bound while the field has the
// keyboard, ahead of the editor's own keys (as `SourceField` binds a block's).
let unbindEscape: (() => void) | undefined
function inlineFocused() {
  releaseEscape()
  unbindEscape = keymap.bind({ escape: cancel }, { overFocused: true, when: "always" })
}
function releaseEscape() {
  unbindEscape?.()
  unbindEscape = undefined
}
// Released whenever the field closes (Enter and Backspace close it without a
// blur of their own), and with the atom.
watch(editing, (open) => {
  if (!open) releaseEscape()
})
onUnmounted(releaseEscape)

// A freshly made empty atom (the `$$ ` rule, the slash menu's Math) opens its
// field at once while the editor has the keyboard, as main's source view
// does ("starts in edit mode"); after the transaction that made it, so the
// selection it sets is the last.
if (!source.value && !isImage.value && props.editor.isFocused) queueMicrotask(edit)
</script>

<template>
  <View :class="frame" @layout="(e) => (room = e.bounds.size.width)">
    <!-- While its field is open, a block's render stays above it, only to look at. -->
    <View v-if="editCrops" testID="block-render-editing" class="mb-2 gap-1" accessibilityLabel="Rendered">
      <View v-for="crop in editCrops" :key="`${crop.page}:${crop.x}:${crop.y}`" testID="block-render" class="overflow-hidden" :style="cropBox(crop)">
        <Image :src="crop.image" :fadeDuration="0" accessibilityLabel="" class="absolute" :style="pageBox(crop)" />
      </View>
    </View>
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
      @focus="inlineFocused"
      @blur="blurred"
      @keyPress="(e) => (e.key === 'Backspace' && draft === '' ? remove() : undefined)"
    />
    <View v-else-if="crops" role="button" :accessibilityLabel="`Edit ${shown}`" class="gap-1" @press="edit">
      <View v-for="(crop, i) in crops" :key="`${crop.page}:${crop.x}:${crop.y}`" testID="block-render" class="overflow-hidden" :style="cropBox(crop)">
        <Image
          :src="crop.image"
          :placeholder="before?.crops[i]?.image"
          :fadeDuration="0"
          accessibilityLabel=""
          class="absolute"
          :style="pageBox(crop)"
        />
      </View>
      <Text class="absolute top-0 right-0 rounded border border-border bg-background px-1.5 text-xs text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity duration-120 motion-reduce:transition-none">Typst · click to edit</Text>
    </View>
    <View v-else-if="showsPicture" role="button" :accessibilityLabel="`Edit ${shown}`" @press="edit">
      <Image
        testID="image-picture"
        :src="picture!"
        :accessibilityLabel="String((props.node.attrs as { alt?: unknown }).alt ?? '')"
        :style="pictureBox"
        @load="(e) => (natural = { width: e.size.width, height: e.size.height })"
      />
    </View>
    <ReferenceChip v-else-if="reference" :reference="reference!" @jump="(path) => refs()?.jump(path)" @edit="edit" />
    <View v-else role="button" :accessibilityLabel="`Edit ${shown}`" @press="edit">
      <Text v-if="note" testID="raw-note" :class="noteClass">{{ note?.text }}</Text>
      <Text v-else class="font-mono text-sm text-foreground">{{ shown }}</Text>
    </View>
    <!-- The compile's problems in this block (main's diagnostics under a block). -->
    <View v-if="problems.length && !editing" class="mt-1 gap-0.5">
      <Text
        v-for="problem in problems"
        :key="`${problem.severity}:${problem.message}`"
        testID="block-problem"
        :class="problem.severity === 'error' ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'"
      >{{ problem.message }}</Text>
    </View>
  </View>
</template>
