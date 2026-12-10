// A pane's source mode: the shown block document (a page or an opened file)
// edited as Typst text instead of blocks, with the live preview (the web app's
// `useSourceMode.ts`).
//
// While it is open the text is the truth. It compiles as typed (the preview
// compiles `previewSource`, so errors and jumps point into it), and after a
// pause in typing it is parsed and the blocks that changed are replaced, so
// the page stays a block document that every other view and the store keep
// reading. The text isn't rewritten from the blocks, because serializing
// normalizes spacing: edits made elsewhere come in as the one stretch of the
// serialized document they changed.
//
// One per pane (`sourceModeOf`), living as long as the window: the pane's
// switch, its editor and its preview are separate slots that share it.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { createRichEditor, type RichEditorSession } from "nsh/base"
import { computed, ref, shallowRef } from "nsh-vue"
import { mycelExtensions } from "../editor/schema"
import { parseBlocks, stringifyBlocks, toBlocks, toTypst, type BlockDoc, type Problem } from "../native/engine"
import type { PaneKey } from "../shell/layout"
import { DOC_FILE, sourceDiagnostics, type SourceDiagnostic } from "./diagnostics"
import { applyBlocks, SOURCE_META, textEdit, type BlockSession, type Normalize, type TextEdit } from "./sync"
import { utf16Offset } from "./text"

/** What source mode needs of the source editor while it shows. */
export interface SourceSink {
  /** Apply an edit made elsewhere; the caret moves with the text around it. */
  applyEdit(edit: TextEdit): void
  /** The text as the editor has it now. */
  text(): string
  /** Put the caret at UTF-16 offset `offset`, scrolled into view, and focus the editor. */
  select(offset: number): void
}

/** How source text and blocks convert; the engine's by default, replaced in tests. */
export interface SourceModeDeps {
  /** The blocks of `source`, or `null` when it can't be turned into blocks. */
  parse(source: string): Promise<BlockDoc | null>
  serialize(doc: BlockDoc): Promise<string>
  normalize: Normalize
}

/** What a session's `transaction` event carries (`view/session.rs` `change_events`). */
interface TransactionEvent {
  docChanged?: boolean
  meta?: string[]
}

/** Parse and update the blocks this long after typing stops. */
export const SYNC_DELAY_MS = 500

let scratch: RichEditorSession | undefined
/** A document as the block editor holds it: read back through an editor of the same schema. */
export const normalizeBlocks: Normalize = (doc) => {
  scratch ??= createRichEditor({ extensions: mycelExtensions(), content: '{"type":"doc","content":[{"type":"paragraph"}]}', format: "json" })
  scratch.setContent(stringifyBlocks(doc), "json")
  return scratch.getJSON() as BlockDoc
}

export const engineDeps: SourceModeDeps = {
  async parse(source) {
    try {
      return parseBlocks(await toBlocks(source))
    } catch {
      return null
    }
  },
  serialize: (doc) => toTypst(stringifyBlocks(doc)),
  normalize: normalizeBlocks,
}

export function createSourceMode(deps: SourceModeDeps = engineDeps) {
  const open = ref(false)
  /** The text the editor starts from (set on opening); the editor owns it after. */
  const initial = ref("")
  /** Bumped on every opening, so the editor is made afresh for the new text. */
  const generation = ref(0)
  /** The text as the editor has it: what the preview compiles while open. */
  const text = ref("")
  /** The last compile's errors and warnings in the shown text, offsets into `compiled`. */
  const diagnostics = shallowRef<readonly SourceDiagnostic[]>([])
  /** The text the last compile read (diagnostics' and jumps' byte offsets point into it). */
  const compiled = ref("")
  /** Why source mode did something the user didn't ask for, until dismissed. */
  const notice = ref<string | null>(null)
  /** The shown document's block editor; source edits land in it. */
  const session = shallowRef<RichEditorSession | null>(null)
  /** Whether the shown document takes edits (a page is read-only until checked). */
  const editable = ref(false)
  /** Whether the switch can turn source mode on: a block document that takes edits. */
  const available = computed(() => session.value !== null && editable.value)

  /** Typed text not yet parsed into blocks. */
  let dirty = false
  /** The blocks serialized as they were after the last sync: what edits elsewhere are compared with. */
  let baseline = ""
  /** `baseline` parsed: the blocks and template as the source expresses them, which typed edits change. */
  let base: BlockDoc | undefined
  /**
   * Bumped when the pane shows another document. A sync that started before
   * then must not land: its text belongs to the document that was shown.
   */
  let shownGeneration = 0
  let syncTimer: ReturnType<typeof setTimeout> | undefined
  /** Syncs run one at a time. */
  let syncing: Promise<void> = Promise.resolve()
  let sink: SourceSink | undefined
  let stopListening: (() => void) | undefined

  const notify = (message: string) => {
    notice.value = message
  }

  /** Take the editor's blocks as the point the source is in step with. */
  async function takeBaseline(editor: BlockSession): Promise<string> {
    const source = await deps.serialize(editor.getJSON() as BlockDoc)
    baseline = source
    base = (await deps.parse(source)) ?? undefined
    return source
  }

  async function show() {
    const editor = session.value
    if (!editor) return
    const shownAt = shownGeneration
    const source = await takeBaseline(editor)
    if (shownAt !== shownGeneration) return
    text.value = source
    compiled.value = ""
    dirty = false
    diagnostics.value = []
    initial.value = source
    generation.value++
    open.value = true
  }

  /** Open source mode, or close it once the typed text is in the blocks. */
  async function setOpen(on: boolean) {
    if (on === open.value) return
    if (on) {
      if (!available.value) return
      notice.value = null
      await show()
      return
    }
    await flush()
    // Text that couldn't become blocks stays where it can still be fixed or copied.
    if (dirty) {
      notify("The Typst source couldn't be turned into blocks, so it stays open.")
      return
    }
    open.value = false
    diagnostics.value = []
  }

  /** The editor reports typing. */
  function changed(next: string) {
    if (next === text.value) return
    text.value = next
    dirty = true
    clearTimeout(syncTimer)
    syncTimer = setTimeout(() => void flush(), SYNC_DELAY_MS)
  }

  /** Parse the typed text now and put the blocks that changed in the document. */
  function flush(): Promise<void> {
    clearTimeout(syncTimer)
    syncing = syncing.then(async () => {
      const editor = session.value
      if (!dirty || !editor) return
      const shownAt = shownGeneration
      const source = text.value
      const doc = await deps.parse(source)
      // Unparseable text stays in the editor; the blocks keep the last good version.
      if (!doc || shownAt !== shownGeneration || session.value !== editor) return
      try {
        applyBlocks(editor, doc, base, deps.normalize)
      } catch (error) {
        notify(`The Typst source couldn't be put into the blocks: ${String(error)}`)
        return
      }
      await takeBaseline(editor)
      if (text.value === source) dirty = false
    })
    return syncing
  }

  /** The document changed elsewhere (undo in the block editor, another pane, a template option). */
  async function changedElsewhere() {
    const editor = session.value
    if (!open.value || !editor) return
    // Our own typing goes in first, so it isn't undone by the edit coming in.
    await flush()
    if (session.value !== editor) return
    const before = baseline
    const next = await takeBaseline(editor)
    if (!sink || next === before) return
    // Text as the blocks serialized it takes the edit where it was made; text
    // spaced its own way is replaced over the whole stretch that differs.
    const current = sink.text()
    const edit = current === before ? textEdit(before, next) : textEdit(current, next)
    if (edit) sink.applyEdit(edit)
    text.value = sink.text()
  }

  /**
   * The pane shows `editor`'s document now (another page or file, or none).
   * Text typed in the last moment before leaving can't reach the old
   * document any more.
   */
  function attach(editor: RichEditorSession | null) {
    if (editor === session.value) return
    shownGeneration++
    clearTimeout(syncTimer)
    stopListening?.()
    stopListening = undefined
    if (open.value && dirty) notify("The last edits to the Typst source weren't kept: the document changed before they were saved.")
    dirty = false
    session.value = editor
    if (!editor) return
    stopListening = editor.on("transaction", (payload: unknown) => {
      const event = payload as TransactionEvent
      if (event.docChanged && !event.meta?.includes(SOURCE_META)) void changedElsewhere()
    })
    if (open.value) void show()
  }

  /** `editor` went (its document closed); nothing changes if another one shows already. */
  function detach(editor: RichEditorSession) {
    if (session.value === editor) attach(null)
  }

  /** The source editor registers itself for edits made elsewhere and jumps. */
  function connect(next: SourceSink | undefined) {
    sink = next
  }

  /** What the preview compiles: the typed text while open, else `fallback` (the blocks' Typst). */
  function previewSource(fallback: string): string {
    return open.value ? text.value : fallback
  }

  /** A compile of `source` finished with `problems`: those in the shown text are underlined. */
  function showCompiled(source: string, problems: readonly Problem[]) {
    if (!open.value) return
    compiled.value = source
    diagnostics.value = sourceDiagnostics(problems, source)
  }

  /**
   * A jump from the preview to byte `offset` of `file`: the caret goes there
   * when it is the shown text and source mode is open. Whether it did.
   */
  function reveal(file: string, offset: number): boolean {
    if (!open.value || !sink || file !== DOC_FILE) return false
    sink.select(utf16Offset(compiled.value || text.value, offset))
    return true
  }

  /** The pane closes: the typed text goes in, then nothing more is listened to. */
  async function close() {
    await flush()
    attach(null)
  }

  return {
    open,
    initial,
    generation,
    text,
    diagnostics,
    compiled,
    notice,
    available,
    editable,
    setOpen,
    toggle: () => setOpen(!open.value),
    changed,
    flush,
    attach,
    detach,
    connect,
    previewSource,
    showCompiled,
    reveal,
    close,
    dismissNotice: () => (notice.value = null),
  }
}

export type SourceMode = ReturnType<typeof createSourceMode>

const modes = new Map<PaneKey, SourceMode>()

/** Pane `pane`'s source mode, made on first use. */
export function sourceModeOf(pane: PaneKey): SourceMode {
  let mode = modes.get(pane)
  if (!mode) modes.set(pane, (mode = createSourceMode()))
  return mode
}
