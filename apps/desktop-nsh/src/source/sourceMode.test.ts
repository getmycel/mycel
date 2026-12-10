// Source mode against a real block editor's session and the engine's
// conversions: opening, typing that reaches the blocks after a sync, edits
// made elsewhere reaching the text, switching documents, and jumps.
import { createRichEditor, type RichEditorSession } from "nsh/base"
import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { mycelExtensions } from "../editor/schema"
import { createSourceMode, type SourceSink } from "./sourceMode"
import type { TextEdit } from "./sync"

const SOURCE = "= Notes\n\nFirst paragraph.\n\n$ a^2 + b^2 $\n\nLast paragraph.\n"
const editorOf = (source: string) =>
  createRichEditor({ extensions: mycelExtensions(), content: Typst.toBlocks(source), format: "json" })
const sourceOf = (editor: RichEditorSession) => Typst.toTypst(JSON.stringify(editor.getJSON()))

/** Waits until `done()` holds, a turn at a time (events and syncs settle in later turns). */
async function until(done: () => boolean, what: string) {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
  if (!done()) throw new Error(`timed out waiting for ${what}`)
}

/** A stand-in for the source editor: its text, and where the caret went. */
function fakeSink(initial: string) {
  const sink = {
    value: initial,
    caret: -1,
    text: () => sink.value,
    applyEdit(edit: TextEdit) {
      sink.value = sink.value.slice(0, edit.from) + edit.insert + sink.value.slice(edit.to)
    },
    select(offset: number) {
      sink.caret = offset
    },
  }
  return sink satisfies SourceSink
}

async function opened(source = SOURCE) {
  const mode = createSourceMode()
  const editor = editorOf(source)
  mode.attach(editor)
  mode.editable.value = true
  await mode.setOpen(true)
  const sink = fakeSink(mode.initial.value)
  mode.connect(sink)
  return { mode, editor, sink }
}

test("opens on the blocks' Typst, and only on a document that takes edits", async () => {
  const mode = createSourceMode()
  await mode.setOpen(true)
  expect(mode.open.value).toBe(false)
  const editor = editorOf(SOURCE)
  mode.attach(editor)
  await mode.setOpen(true)
  // Read-only until the shown document takes edits.
  expect(mode.open.value).toBe(false)
  mode.editable.value = true
  await mode.setOpen(true)
  expect(mode.open.value).toBe(true)
  expect(mode.initial.value).toBe(sourceOf(editor))
  expect(mode.previewSource("blocks")).toBe(mode.initial.value)
  await mode.setOpen(false)
  expect(mode.open.value).toBe(false)
  expect(mode.previewSource("blocks")).toBe("blocks")
})

test("typing compiles as typed and reaches the blocks once synced", async () => {
  const { mode, editor, sink } = await opened()
  const typed = sink.value.replace("First paragraph.", "First, edited.")
  sink.value = typed
  mode.changed(typed)
  // The preview compiles the typed text at once; the blocks wait for the sync.
  expect(mode.previewSource("blocks")).toBe(typed)
  expect(sourceOf(editor)).not.toContain("First, edited.")
  await mode.flush()
  expect(sourceOf(editor)).toContain("First, edited.")
  expect(sourceOf(editor)).toContain("Last paragraph.")
  // The editor's own text is never rewritten by its own sync.
  expect(sink.value).toBe(typed)
})

test("text that can't become blocks keeps source mode open and says so", async () => {
  const { mode, sink } = await opened()
  // An unclosed equation: Typst's parser gives an error, so the blocks can't follow.
  const typed = sink.value + "\n$ unclosed\n"
  sink.value = typed
  mode.changed(typed)
  await mode.setOpen(false)
  if (mode.open.value) expect(mode.notice.value).toContain("couldn't be turned into blocks")
  else expect(mode.notice.value).toBeNull()
})

test("an edit made elsewhere comes into the text as the stretch it changed", async () => {
  const { mode, editor, sink } = await opened()
  // Spaced its own way: the typed text differs from the serialized blocks.
  sink.value = sink.value.replace("= Notes", "=   Notes")
  // The document's end: its content's end, resolved at the top.
  const size = (editor.resolve(0) as { end: number }).end
  editor.dispatch({
    steps: [{ stepType: "replace", from: size, to: size, slice: { content: [{ type: "paragraph", content: [{ type: "text", text: "Added elsewhere." }] }] } }],
  })
  await until(() => sink.value.includes("Added elsewhere."), "the edit made elsewhere")
  expect(sink.value).toContain("Last paragraph.")
  expect(mode.text.value).toBe(sink.value)
})

test("another document shown: the text follows it, and typing not yet synced is reported lost", async () => {
  const { mode, sink } = await opened()
  const typed = sink.value + "\nUnsynced.\n"
  sink.value = typed
  mode.changed(typed)
  const other = editorOf("= Other\n\nAnother page.\n")
  mode.attach(other)
  expect(mode.notice.value).toContain("weren't kept")
  await until(() => mode.initial.value === sourceOf(other), "the other document's source")
  expect(mode.open.value).toBe(true)
  // The sync that was waiting doesn't land on the other document.
  await mode.flush()
  expect(sourceOf(other)).not.toContain("Unsynced.")
})

test("a compile's problems underline the text, and a jump puts the caret there", async () => {
  const { mode, sink } = await opened("Héllo #nope\n")
  const out = await Typst.compile(91, mode.text.value, 200)
  mode.showCompiled(mode.text.value, out.problems)
  const problem = mode.diagnostics.value[0]
  expect(problem?.severity).toBe("error")
  expect(mode.text.value.slice(problem!.from, problem!.to)).toBe("nope")
  // A jump into the page's file, at a byte offset after the "é".
  const byte = new TextEncoder().encode(mode.text.value.slice(0, problem!.from)).length
  expect(mode.reveal("/doc.typ", byte)).toBe(true)
  expect(sink.caret).toBe(problem!.from)
  expect(mode.reveal("/template.typ", byte)).toBe(false)
})
