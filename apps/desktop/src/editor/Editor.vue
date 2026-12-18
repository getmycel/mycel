<script setup lang="ts">
// A document in Mycel's block editor, as the editor's document JSON.
// `content` is read once, when the editor is made; `ready` reports the
// document as the editor shows it then (its schema may have filled in
// defaults), and every edit reports the document.
//
// Around the document: the block menu under the caret (`/`, `#`), the format
// bubble over selected text, the link bubble at a link, the context menu
// (right click, Shift+F10, the Menu key) and the block handle beside the
// caret's block, which opens the same menu and drags the block. Alt+F10
// puts the keys on the bubble's buttons, Escape gives them back to the text
// (`toolbarKeys.ts`).
import { Text, View, type ContextMenuEvent, type GestureResponderEvent, type ViewProps, type ViewRef } from "nsh"
import { RichEditor, RichEditorPlugin, createRichEditor, defineExtension, redo, undo, type RichEditorSession, type RichNodeJSON } from "nsh/base"
import { openUrl } from "nsh"
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue"
import { POPUP_ENTER } from "../ui/motion"
import { registerEditorBridge } from "../pane/editor-bridge"
import { register } from "../shell/commands"
import type { PaneKey } from "../shell/layout"
import { currentTheme } from "../shell/theme"
import { createEditorBridge, measuredBox, onDocChange } from "./bridge"
import ActionMenu from "../ui/ActionMenu.vue"
import OptionList from "../ui/OptionList.vue"
import { popupMenu } from "../ui/menu"
import { menuEntries, menuTarget, runMenuEntry } from "./blockMenu"
import { topBlockAt, topBlocks } from "./blocks"
import { documentTitle } from "../library/templateOptions"
import { selectionRange } from "./selection"
import FormatBubble from "./FormatBubble.vue"
import { FORMAT_BUTTONS, FORMAT_MARKS, LINK_BUTTONS, applyLink, formatState, removeLink, setColor, toggleFormat, type FormatMark } from "./format"
import { createToolbarKeys } from "./toolbarKeys"
import LinkBubble from "./LinkBubble.vue"
import { openEditorContext } from "./editorContext"
import { createEditorExtras } from "./extras"
import { followLooks } from "./followLooks"
import { useHeadingNumbers } from "./headingNumbers"
import { problemLine, useBlockProblems } from "./blockProblems"
import { useBlockGap } from "./blockGap"
import { COLUMN_GUTTER, clampEditorZoom, columnGutter, editorZoom, sizedText, zoomKeysPlugin } from "./zoom"
import { COLUMN_SETTLE_MS, columnPoints } from "./oneColumn"
import { wheelFactor } from "../preview/zoom"
import { addImageFiles, dropPosition, imageFilesOf, imageResolver, type GivenFile } from "./images/imageFiles"
import { notify } from "../dialogs/toasts"
import { isNotNative } from "../native/not-native"

/** What a view hears when files are dropped on it (`onFileDrop`). */
type FileDropEvent = Parameters<NonNullable<ViewProps["onFileDrop"]>>[0]
import { previewIn } from "../preview/registry"
import Backlinks from "./links/Backlinks.vue"
import FrontMatter from "./frontmatter/FrontMatter.vue"
import { showDialog } from "../dialogs/dialogs"
import { useTemplateOptions } from "../library/optionsSource"
import { createSlashMenu, editorTick } from "./menus"
import { createTypstPaste } from "./paste"
import { createAtomKeys } from "./sourceOpen"
import { mycelExtensions } from "./schema"
import { markStyles } from "./styleMarks"
import { watchTypedCode } from "./typedCode"
import { watchTypedRules } from "./typing"

/** `pane`: the pane the editor is in, for the preview and the rail (`src/pane/editor-bridge.ts`). */
const props = withDefaults(defineProps<{ content: string; editable?: boolean; pane?: PaneKey; pageId?: string | null; ownsOptions?: boolean }>(), {
  editable: true,
  pane: undefined,
  pageId: null,
  ownsOptions: false,
})
const emit = defineEmits<{
  change: [blocks: string]
  ready: [blocks: string]
  /** The editor's session, once (source mode replaces its blocks; `src/source/`). */
  session: [editor: RichEditorSession]
  /** The editor added files to its page (a pasted image, a source's `.bib`): the rail lists them again. */
  filesChanged: []
}>()

// The templates', plugins', references' and page links' share of the editor (`extras.ts`).
/** What this editor shares with its atoms' node views. */
const shared = openEditorContext()
onUnmounted(shared.close)
// Its page's files changed from here (`context.files`): the parent's rail reads them again.
watch(shared.context.files, () => emit("filesChanged"))
// Image blocks show the page's file their `src` names (`images/imageFiles.ts`).
shared.context.resolveImage = imageResolver(() => props.pageId ?? null)
const extras = createEditorExtras({ pageId: () => props.pageId ?? null, editor: shared.context })
const slash = createSlashMenu(extras.slash)
/** Typst source pasted as blocks, Mod-Shift-V as plain text. */
const paste = createTypstPaste()
/** Enter on a selected math, Typst or call atom opens its source. */
const atomKeys = createAtomKeys()
/** Mod-K opens the link editor for the selection or the link at the caret. */
const linkKey = new RichEditorPlugin("mycelLinkKey").captureKeys(["Mod-k"], () => startLinkEdit())
linkKey.capturing = true
/** Ctrl/⌘ +, − and 0 zoom the editor (`zoom.ts`). */
const zoomKeys = zoomKeysPlugin()
void editorZoom.load()
/** The window's editor zoom, which this editor's text, column and rendered blocks scale by. */
const zoom = computed(() => editorZoom.get())
watch(zoom, (value) => (shared.context.zoom.value = value), { immediate: true })

/** Ctrl/⌘ + wheel zooms; any wheel may have scrolled the editor. */
function onWheel(event: { delta: { y: number }; deltaMode: "points" | "lines"; modifiers: { control: boolean; platform: boolean } }) {
  if (event.modifiers.control || event.modifiers.platform) editorZoom.set(clampEditorZoom(Math.round(zoom.value * wheelFactor(event.delta.y, event.deltaMode) * 100) / 100))
  measureSoon()
}

const editor = createRichEditor({
  extensions: [
    ...mycelExtensions({ editorId: shared.id }),
    ...extras.extensions,
    // Above the keymaps, so the menu's Enter picks before it splits the paragraph.
    defineExtension({ name: "mycelMenus", priority: 1000, addProseMirrorPlugins: () => [slash.plugin, linkKey, paste.plugin, atomKeys.plugin, zoomKeys] }),
  ],
  content: props.content,
  format: "json",
  editable: props.editable,
})
slash.attach(editor)
paste.attach(editor)
atomKeys.attach(editor)
extras.attach(editor)
/** The template line and arguments above the document (`frontmatter/`). */
const template = computed(() => extras.template.template.value)
// The editor that owns the page's template gives the Template options dialog its source.
if (props.ownsOptions) {
  const state = extras.template
  useTemplateOptions({
    template: () => state.optionsTemplate.value,
    signature: () => state.optionsSignature.value,
    ownLayout: () => state.ownLayout.value,
    save: (args) => state.saveArgs(args),
  })
}

// What the pane's preview and rail ask of this editor.
const box = measuredBox()
const bridge = createEditorBridge(editor, box)
// Once mounted: registering during setup would change what the parent is rendering.
let unregister: (() => void) | undefined
onMounted(() => {
  if (props.pane) unregister = registerEditorBridge(props.pane, bridge)
})

// ---- Where the editor is scrolled -----------------------------------------------
// The view tells the bridge how far it is scrolled (`bridge.scroll()`) and takes its scrolls
// (`bridge.scrollTo`): see the header of `./bridge.ts`.

const root = ref<ViewRef>()
const marker = ref<ViewRef>()
const markerTop = ref(0)

/** Whether NSH has reported the scroll itself: then it isn't measured any more. */
let scrollReported = false
/** The editor's own report of its scroll, each time it moves (each frame of a smooth scroll). */
function onEditorScroll(offset: number) {
  scrollReported = true
  box.setOffset(Math.max(0, offset))
}

/** Reads the scroll: the first block's place in the content less its place on the page, from the viewport's top (until NSH reports it). */
async function measureScroll() {
  if (scrollReported) return
  const frame = await root.value?.measure()
  try {
    const inContent = editor.nodeRect(0) as { y: number } | null
    const onPage = editor.pageNodeRect(0) as { y: number } | null
    if (frame && inContent && onPage) box.setOffset(Math.max(0, Math.round(frame.pagePosition.y + inContent.y - onPage.y)))
  } catch {
    // An empty or changing document: the offset stays as it was.
  }
}

let measureTimers: ReturnType<typeof setTimeout>[] = []
/** Measures soon, and again once a smooth scroll has had time to run. The editor reports no scroll, so a wheel, a caret move or a resize is the cue. */
function measureSoon() {
  measureTimers.forEach(clearTimeout)
  measureTimers = [0, 120, 320].map((ms) => setTimeout(() => void measureScroll().catch(() => undefined), ms))
}
editor.on("transaction", measureSoon)
box.onScrollTo((offset, animated) => {
  markerTop.value = Math.max(0, offset)
  marker.value?.reveal({ vertical: "start", animated })
  measureSoon()
})
onUnmounted(() => measureTimers.forEach(clearTimeout))
// Edit > Undo and Redo act on the editor that last had the keyboard.
let commandStops: (() => void)[] = []
function claimCommands() {
  commandStops.forEach((stop) => stop())
  commandStops = [
    register("undo", () => editor.run(undo()), () => editor.can(undo())),
    register("redo", () => editor.run(redo()), () => editor.can(redo())),
  ]
}
editor.on("focus", claimCommands)
onUnmounted(() => {
  unregister?.()
  bridge.dispose()
  commandStops.forEach((stop) => stop())
})

/**
 * What the empty paragraph with the caret suggests (main's `empty-line.ts`):
 * only that one, at the top level, so never in a table cell. By type, as
 * `placeholder` alone shows in an empty document only.
 */
const EMPTY_LINE_HINT = "Type / for blocks, # for Typst functions"

const blocks = () => JSON.stringify(editor.getJSON())
/** How the document's colours, fills and call marks look (`styleMarks.ts`), kept while they stay the same. */
const marksLook = shallowRef(markStyles(editor.getJSON()))
let marksKey = JSON.stringify(marksLook.value)
onDocChange(editor, (json) => {
  emit("change", json)
  const next = markStyles(JSON.parse(json) as RichNodeJSON)
  const key = JSON.stringify(next)
  if (key === marksKey) return
  marksKey = key
  marksLook.value = next
})
watchTypedRules(editor)
watchTypedCode(editor)
// What the pane's last compile drew of the blocks and found wrong in them (`looks.ts`).
onUnmounted(
  followLooks(editor, shared.context, () => {
    const preview = props.pane ? previewIn(props.pane) : null
    const engine = preview?.engine.value
    if (!preview || engine === undefined) return null
    const compile = preview.session.compile
    return {
      source: compile.compiled.value,
      ok: compile.ok.value,
      pages: compile.pages.value,
      issues: compile.issues.value,
      pageSizes: compile.details.value?.pageSizes ?? null,
      engine,
      dark: currentTheme.value.scheme === "dark",
    }
  }),
)
// After setup, once whoever made this listens.
queueMicrotask(() => {
  emit("session", editor)
  emit("ready", blocks())
})
// Immediate: the prop can change between the editor's creation (which read it) and this watch's first
// reading, which runs after `onMounted`. The second pane's editor is made read-only and becomes editable
// once its own bridge registers there (`mirrors` in Workspace.vue); without the first call it stayed read-only.
watch(
  () => props.editable,
  (editable) => editor.setEditable(editable ?? true),
  { immediate: true },
)

const tick = editorTick(editor)
const format = computed(() => (tick.value, formatState(editor)))
/** Moves with each layout of the document, after which places in it are read again. */
const laidOut = ref(0)

/** The headings' numbers as the template prints them, drawn in the content layer (`headingNumbers.ts`). */
const headingNumbers = useHeadingNumbers(editor, shared.context, tick, laidOut, (level) =>
  // The heading's typography without its margin: the number sits on its first line.
  ["font-bold text-foreground", headingSize(level)].join(" "),
)

/** A title block's classes: its own type, larger than a heading's. */
const titleClass = computed(() => `font-bold text-foreground ${sizedText(36, 44, zoom.value)}`)
/**
 * The empty title blocks (`#title()`) and where the content layer draws the
 * title `set document(title: ..)` gives over each, dimmed: the text Typst
 * prints there. Without one, a hint.
 */
const documentTitles = computed(() => {
  tick.value
  laidOut.value
  const text = documentTitle(template.value) ?? "Document title"
  return topBlocks(editor.getJSON()).flatMap((block) => {
    if (block.node.type !== "title" || block.node.content?.length) return []
    try {
      const box = editor.nodeRect(block.from) as { x: number } | null
      const line = editor.coordsAtPos(block.from + 1) as { y: number } | null
      return box && line ? [{ from: block.from, text, left: box.x, top: line.y }] : []
    } catch {
      return []
    }
  })
})

/** The last compile's problems on ordinary blocks: a rule beside each and its messages under it (`blockProblems.ts`). */
const blockProblems = useBlockProblems(editor, shared.context, tick, laidOut)
useBlockGap(editor, tick, zoom)
/** A problem message's classes at the zoom. */
const problemClass = (severity: "error" | "warning"): string =>
  `${sizedText(12, 16, zoom.value)} ${severity === "error" ? "text-destructive" : "text-muted-foreground"}`

// ---- Links ----------------------------------------------------------------

/** The link editor is open (Mod-K, the bubble's Link, the menus' Edit link). */
const linkEditing = ref(false)
function startLinkEdit() {
  const now = formatState(editor)
  if (now.canFormat || now.href !== null) linkEditing.value = true
}
function saveLink(href: string) {
  applyLink(editor, href)
  linkEditing.value = false
  editor.focus()
}
/** Opens the link at the caret (http(s) and mail through the system). */
function openLink() {
  const href = format.value.href
  // A link to a page opens the page.
  if (href && !extras.links.open(href)) void openUrl(href)
}
function cancelLink() {
  linkEditing.value = false
  editor.focus()
}
// The link editor belongs to the selection it opened for.
watch(
  () => (tick.value, editor.selection.anchor),
  () => {
    if (linkEditing.value && !formatState(editor).canFormat && formatState(editor).href === null) linkEditing.value = false
  },
)

/** What floats by the caret: the block menu, else the link editor or bubble, else the format bubble. */
const bubble = computed<"slash" | "link" | "format" | null>(() => {
  tick.value
  if (slash.state.value) return "slash"
  if (linkEditing.value || (format.value.href !== null && !format.value.canFormat)) return "link"
  // Not only while the editor has the focus: a press on the bubble takes it.
  if (format.value.canFormat) return "format"
  return null
})
// The rows follow the items only, not the highlight: an arrow keeps the same items (`moveActive`), so the
// list isn't rebuilt with every key (nsh 0.10 loses its rows when a keyed list is replaced by equal rows).
const slashItems = computed(() => slash.state.value?.items ?? [])
const slashOptions = computed(() => slashItems.value.map((item) => ({ key: item.id, label: item.label, hint: item.hint })))

// ---- Alt+F10: the keys on the bubble's buttons ------------------------------------

/** The buttons of the bubble shown, in the order the keys walk them; none for the block menu or the link editor. */
const bubbleButtons = (): readonly string[] =>
  bubble.value === "format" ? FORMAT_BUTTONS : bubble.value === "link" && !linkEditing.value ? LINK_BUTTONS : []
/** Bumped to open the format bubble's colour menu from the keys. */
const colorRequest = ref(0)
const toolbar = createToolbarKeys({
  count: () => bubbleButtons().length,
  // A mark toggles and the keys stay; the colour menu and the link editor take them.
  keeps: (index) => (FORMAT_MARKS as readonly string[]).includes(bubbleButtons()[index] ?? ""),
  press: (index) => pressBubble(bubbleButtons()[index]),
})
function pressBubble(button: string | undefined) {
  if ((FORMAT_MARKS as readonly string[]).includes(button ?? "")) return toggle(button as FormatMark)
  if (button === "color") colorRequest.value++
  else if (button === "link" || button === "edit") startLinkEdit()
  else if (button === "open") openLink()
  else if (button === "remove") {
    removeLink(editor)
    editor.focus()
  }
}
editor.on("focus", () => toolbar.focused())
editor.on("blur", () => toolbar.blurred())
if (editor.isFocused) toolbar.focused()
onUnmounted(() => toolbar.dispose())
// The selection moving or the bubble changing gives the keys back to the text.
// Compared as a key: nsh-vue's watch may run on any change it read, even one that leaves these alone (a mark toggled).
let toolbarPlace = ""
watch(
  () => `${bubble.value}:${linkEditing.value}:${(tick.value, editor.selection.anchor)}:${editor.selection.head}`,
  (place) => {
    if (place !== toolbarPlace) toolbar.leave()
    toolbarPlace = place
  },
  { immediate: true },
)
/** The button the keys are on, `null` while they are the text's. */
const marked = computed(() => toolbar.active.value)

function toggle(mark: FormatMark) {
  editor.run(toggleFormat(mark))
  editor.focus()
}
function color(value: string | null) {
  editor.run(setColor(value))
  editor.focus()
}

// ---- Image files pasted or dropped ----------------------------------------------

/** Stores the pictures among `files` with the page and inserts them at `at` (between blocks), else at the selection. */
async function addImages(files: readonly GivenFile[], at: number | null) {
  if (!imageFilesOf(files).length || !editor.isEditable) return
  const id = props.pageId
  if (!id) return notify("Images are kept with a page: open or make one first.", true)
  try {
    await addImageFiles(editor, id, files, at)
    shared.context.files.value++
  } catch (error) {
    notify(isNotNative(error) ? "Adding images isn't available in this build yet." : `Couldn't add the image: ${error instanceof Error ? error.message : String(error)}`, true)
  }
}

/** Files dropped from a file manager: the pictures go after the block under the pointer. */
async function droppedFiles(event: FileDropEvent) {
  const read = await Promise.all(
    event.files.map(async (file): Promise<GivenFile[]> => (file.status === "read" && file.file ? [{ name: file.name, mime: file.type, data: new Uint8Array(await file.file.arrayBuffer()) }] : [])),
  )
  const files = read.flat()
  const pos = event.pagePosition ? editor.posAtPageCoords(event.pagePosition) : null
  await addImages(files, dropPosition(editor, pos))
}

// ---- The context menu and the block handle ------------------------------------

/** The block menu's entries at the selection. */
const entries = computed(() => (tick.value, menuEntries(menuTarget(editor))))

/** Runs a menu entry on the caret's block. */
function choose(id: string) {
  runMenuEntry(editor, id, selectionRange(editor).head, { editLink: startLinkEdit })
  editor.focus()
}

/** A right click puts the caret where it was (outside the selection), then opens the menu there. */
function openContextMenu(event: ContextMenuEvent) {
  if (!editor.isEditable) return
  if (event.pointerType !== null) {
    const pos = editor.posAtPageCoords(event.pagePosition)
    const { from, to } = selectionRange(editor)
    if (pos !== null && (pos < from || pos > to)) editor.dispatch({ steps: [], selection: { type: "text", anchor: pos, head: pos } })
  }
  void popupMenu(menuEntries(menuTarget(editor)), choose, event.pagePosition)
}

type Rect = { x: number; y: number; width: number; height: number }
/** Where the caret's top-level block is, for its handle; `null` when none shows. */
const handle = computed<{ start: number; rect: Rect } | null>(() => {
  tick.value
  if (!editor.isEditable) return null
  const block = topBlockAt(editor.getJSON(), selectionRange(editor).head)
  const rect = block ? (editor.nodeRect(block.from) as Rect | null) : null
  return block && rect ? { start: block.from, rect } : null
})

/** The handle in the block's left margin, at its first line. */
const handleStyle = computed(() => (handle.value ? { left: handle.value.rect.x - 32, top: handle.value.rect.y } : {}))

/** The handle's drag: a move past a few points takes the block (a press opens the menu). */
const dragging = ref(false)
function grabBlock(event: GestureResponderEvent) {
  const start = handle.value?.start
  if (start === undefined) return
  dragging.value = true
  editor.dragBlock(start, { x: event.pageX, y: event.pageY })
}
function moveBlock(event: GestureResponderEvent) {
  editor.dragTo({ x: event.pageX, y: event.pageY })
}
function dropBlock() {
  editor.endDrag()
  dragging.value = false
}

/** The room around the text: `py-8` and at least `px-10`, more to centre the column; above and below it the front matter's and the linked-from list's. */
const TEXT_ROOM = 32
const headerHeight = ref(0)
const footerHeight = ref(0)
/** The editor's width, which the column is centred in. */
const paneWidth = ref(0)
/** The room each side of the column (`zoom.ts`). */
const gutter = computed(() => columnGutter(paneWidth.value, zoom.value))
const contentRoom = computed(() => ({
  paddingTop: headerHeight.value + TEXT_ROOM,
  paddingBottom: footerHeight.value + TEXT_ROOM,
  paddingLeft: gutter.value,
  paddingRight: gutter.value,
}))
/** The front matter and the linked-from list line up with the column (they hold `px-10` of their own). */
const besideColumn = computed(() => ({ left: gutter.value - COLUMN_GUTTER, right: gutter.value - COLUMN_GUTTER }))
/**
 * The column's width in points at the editor's scale, which rendered blocks
 * are laid out to (`oneColumn.ts`), as main's `useEditorWidth`: in steps,
 * once a resize settles (at once the first time), and not while hidden.
 */
const columnPt = computed(() => columnPoints(paneWidth.value - 2 * gutter.value, zoom.value))
let columnTimer: ReturnType<typeof setTimeout> | undefined
watch(
  columnPt,
  (width) => {
    clearTimeout(columnTimer)
    if (width <= 0 || width === shared.context.column.value) return
    const wait = shared.context.column.value ? COLUMN_SETTLE_MS : 0
    columnTimer = setTimeout(() => (shared.context.column.value = width), wait)
  },
  { immediate: true },
)
onUnmounted(() => clearTimeout(columnTimer))

/** The editor's own text sizes at 100%, as `[size, leading]` in points: Tailwind's `text-base leading-relaxed`, `text-sm`, `text-3xl`… */
const TEXT = { body: [16, 26], code: [14, 20] } as const
const HEADING_TEXT: Record<number, readonly [number, number]> = { 1: [30, 36], 2: [24, 32], 3: [20, 28] }
/** A heading level's size classes at the zoom. */
const headingSize = (level: number): string => {
  const size = HEADING_TEXT[level]
  return size ? sizedText(size[0], size[1], zoom.value) : sizedText(TEXT.body[0], TEXT.body[1], zoom.value)
}

const classes = computed(() => ({
  content: "py-8",
  nodes: {
    heading: "font-bold text-foreground mt-4",
    title: `${titleClass.value} mt-4`,
    "heading[level=1]": headingSize(1),
    "heading[level=2]": headingSize(2),
    "heading[level=3]": headingSize(3),
    "heading[level=4]": headingSize(4),
    "heading[level=5]": headingSize(5),
    "heading[level=6]": headingSize(6),
    paragraph: `${sizedText(TEXT.body[0], TEXT.body[1], zoom.value)} text-foreground`,
    bulletList: "pl-6",
    orderedList: "pl-6",
    taskList: "pl-6",
    blockquote: "border-l-4 border-border pl-4 text-muted-foreground",
    codeBlock: `font-mono ${sizedText(TEXT.code[0], TEXT.code[1], zoom.value)} bg-muted p-3 rounded-md`,
    functionBlock: "border border-border rounded-md p-3",
    tableHeader: "font-semibold",
  },
  marks: {
    bold: "font-bold",
    italic: "italic",
    underline: "underline",
    strike: "line-through",
    code: "font-mono bg-muted",
    link: "text-primary underline",
  },
  listMarker: "text-muted-foreground",
  taskCheckbox: "mt-1 mr-2 size-4 rounded border border-muted-foreground checked:bg-primary checked:border-primary",
  taskCheckmark: "text-primary-foreground",
  selectedCell: "bg-primary/10",
  tableGrip: "bg-muted-foreground/60 rounded-full",
}))
</script>

<template>
  <View
    ref="root"
    class="flex-1"
    @contextMenu="openContextMenu"
    @wheel="(e) => onWheel(e)"
    @layout="(e) => { box.setViewport(e.bounds.size.height); paneWidth = e.bounds.size.width; laidOut++; measureSoon() }"
    @mouseUp="(e) => extras.links.clicked(e.pagePosition, e.modifiers.control || e.modifiers.platform)"
    @fileDrop="(e) => void droppedFiles(e)"
  >
    <RichEditor
      :editor="editor"
      :classes="classes"
      :styles="{ marks: marksLook, content: contentRoom }"
      :placeholders="{ paragraph: EMPTY_LINE_HINT }"
      bubbleMenuPlacement="bottom"
      @contentSizeChange="(e) => { box.setContent(e.contentSize.height); laidOut++; measureSoon() }"
      @scroll="(e) => onEditorScroll(e.offset.y)"
      @pasteFiles="(e) => void addImages(e.paste.files, null)"
      testID="editor"
      class="flex-1"
    >
      <template #bubbleMenu>
        <!-- A bubble grows in as the other popups do; going from one to another (format to link) swaps at once, and one leaves at once (its content goes with it). -->
        <Transition :enter="POPUP_ENTER">
        <View v-if="bubble">
        <OptionList
          v-if="bubble === 'slash'"
          testID="slash-menu"
          label="Insert a block"
          :options="slashOptions"
          :active="slash.state.value?.active ?? 0"
          @pick="(index) => slash.choose(index)"
        />
        <LinkBubble
          v-else-if="bubble === 'link'"
          :href="format.href"
          :label="extras.links.label(format.href)"
          :editing="linkEditing"
          :marked="marked"
          @open="openLink"
          @edit="linkEditing = true"
          @remove="removeLink(editor)"
          @save="saveLink"
          @cancel="cancelLink"
        />
        <FormatBubble v-else-if="bubble === 'format'" :format="format" :marked="marked" :colorRequest="colorRequest" @toggle="toggle" @color="color" @link="startLinkEdit" />
        </View>
        </Transition>
      </template>
      <template #contentLayer>
        <View ref="marker" class="absolute left-0 size-px" :style="{ top: markerTop }" />
        <!-- Each heading's number, over the spacer before its text (`headingNumbers.ts`). -->
        <View
          v-for="shown in headingNumbers.numbers.value"
          :key="shown.from"
          class="absolute"
          :style="{ left: shown.left, top: shown.top }"
          @layout="(e) => headingNumbers.measured(shown.from, e.bounds.size.width)"
        >
          <Text testID="heading-number" :class="shown.className">{{ shown.number }}</Text>
        </View>
        <!-- The document's title over each empty title block, as Typst prints it there. -->
        <View v-for="shown in documentTitles" :key="`title-${shown.from}`" testID="document-title" class="absolute opacity-50" :style="{ left: shown.left, top: shown.top }">
          <Text :class="titleClass">{{ shown.text }}</Text>
        </View>
        <!-- Each ordinary block's problems, under it in the room its decoration leaves (`blockProblems.ts`). -->
        <View
          v-for="shown in blockProblems.shown.value"
          :key="shown.from"
          class="absolute gap-0.5 pb-2 pl-2 pt-0.5"
          role="group"
          accessibilityLabel="Problems in this block"
          :style="{ left: shown.left, top: shown.top, width: shown.width }"
          @layout="(e) => blockProblems.measured(shown.from, e.bounds.size.height)"
        >
          <Text v-for="problem in shown.list" :key="problemLine(problem)" testID="block-problem" :class="problemClass(problem.severity)">{{ problemLine(problem) }}</Text>
        </View>
        <!-- The front matter and the linked-from list scroll with the document: in the layer over it, in the room its padding leaves. -->
        <View class="absolute top-0" :style="besideColumn" @layout="(e) => (headerHeight = e.bounds.size.height)">
          <FrontMatter
            v-if="template"
            :template="template!"
            @save="(args) => extras.template.saveArgs(args)"
            @saveSetup="(setup) => extras.template.saveSetup(setup)"
            @saveDocument="(args) => extras.template.saveDocument(args)"
            @openOptions="() => showDialog('options')"
          />
        </View>
        <View class="absolute bottom-0" :style="besideColumn" @layout="(e) => (footerHeight = e.bounds.size.height)">
          <Backlinks :pageId="props.pageId ?? null" />
        </View>
        <View
          v-if="handle"
          class="absolute"
          :style="handleStyle"
          :onMoveShouldSetResponder="(_e: unknown, g: { dx: number; dy: number }) => Math.hypot(g.dx, g.dy) > 4"
          :onResponderTerminationRequest="() => false"
          @responderGrant="grabBlock"
          @responderMove="moveBlock"
          @responderRelease="dropBlock"
          @responderTerminate="dropBlock"
        >
          <ActionMenu testID="block-handle" :items="entries" label="Block actions (drag to move)" icon="grip" size="sm" @select="choose" />
        </View>
      </template>
    </RichEditor>
  </View>
</template>
