// What the pane's file views share (main's `AssetFileView.vue`,
// `SourceFileView.vue`, `ChapterEditor.vue`): a file's size as people read
// it, a page file's text, and a writer that saves typing after a pause.
//
// A pause in typing is saved as the one stretch that changed
// (`editPageFile`: one delete and one insert in the file's Y.Text), so an
// edit made elsewhere meanwhile merges with it. The view's offsets are from
// the text it last read or wrote, so the file is read first: a change made
// elsewhere since (Add source appending to the .bib from the other pane)
// moves the view's stretch to where it now is, and is handed to the view to
// show. One at the same place is written over, with a toast. A file Rust
// can't edit in place (a chapter kept as blocks, one gone) is written whole
// (`writePageFile`). A change landing between the read and the edit is not
// seen; Rust applies the edit to the Y.Text as it is then.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { notify } from "../dialogs/toasts"
import { isNotNative } from "../native/not-native"
import { editPageFile, readPageFile, writePageFile } from "../native/workspace"
import { textEdit, type TextEdit } from "../source/sync"

/** `bytes` as `812 B`, `14 KB` or `2.3 MB` (main's rounding). */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Whether `path` is a BibTeX file, whose entries the text view lists. */
export const isBibFile = (path: string): boolean => path.toLowerCase().endsWith(".bib")

/** The text of file `path` of page `id`; `null` once it is gone from the page (or can't be read). */
export async function readPageText(id: string, path: string): Promise<string | null> {
  try {
    const data = await readPageFile(id, path)
    return data ? new TextDecoder().decode(data) : null
  } catch (error) {
    console.warn(`couldn't read ${path}:`, error)
    return null
  }
}

/** How long typing pauses before a file view saves (main's text views save per key through Yjs). */
export const SAVE_DELAY = 300

/** `text` with `edit` made to it. */
export const applyTextEdit = (text: string, edit: TextEdit): string => text.slice(0, edit.from) + edit.insert + text.slice(edit.to)

/**
 * `edit`, made to the same text as `over`, moved to apply after `over` was
 * made; `null` when the two change the same stretch.
 */
export function rebaseEdit(edit: TextEdit, over: TextEdit): TextEdit | null {
  if (edit.from >= over.to) {
    const shift = over.insert.length - (over.to - over.from)
    return { from: edit.from + shift, to: edit.to + shift, insert: edit.insert }
  }
  return edit.to <= over.from ? edit : null
}

/** A view's writes to one text file: the last text written after a pause, or at once by `flush`. */
export interface FileWriter {
  /** Saves `text` `SAVE_DELAY` ms from now, unless more comes first. */
  write(text: string): void
  /** Saves what is waiting now; resolves once it is written (or failed, which is said in a toast). */
  flush(): Promise<void>
}

/** What a file writer tells its view. */
export interface FileWriterHooks {
  /** A write landed (the preview compiles it). */
  saved(): void
  /**
   * The file had changed elsewhere, by `edit` to text `against` (what the
   * view had when it was saved): the view shows it. Without it, such a change
   * isn't merged but written over, and a toast says so.
   */
  outside?(edit: TextEdit, against: string): void
}

/** Writes file `path` of page `id`, which held `initial` when the view read it. */
export function createFileWriter(id: string, path: string, initial: string, hooks: FileWriterHooks, delay: number = SAVE_DELAY): FileWriter {
  /** The text the file has, as far as this view knows: what it read, then what it wrote. */
  let base = initial
  let waiting: string | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let writing: Promise<void> = Promise.resolve()

  /**
   * How to save the view's `text` (`ours` from `base`) over the file as it is
   * now: `edit` to make to it (`null`: write `whole` instead), the whole text
   * the file then has, and the change made elsewhere since, for the view.
   */
  async function plan(text: string, ours: TextEdit): Promise<{ edit: TextEdit | null; whole: string; theirs: TextEdit | null }> {
    const current = await readPageText(id, path)
    // Gone or unreadable: written whole, as the view has it.
    if (current === null) return { edit: null, whole: text, theirs: null }
    const theirs = textEdit(base, current)
    if (!theirs) return { edit: ours, whole: text, theirs: null }
    const ourOnTheirs = rebaseEdit(ours, theirs)
    // Two inserts at one place: theirs goes first in the file (`ourOnTheirs`
    // moves after it), so in the view too.
    const theirOnOurs = theirs.to <= ours.from ? theirs : rebaseEdit(theirs, ours)
    if (!hooks.outside || !ourOnTheirs || !theirOnOurs) {
      notify(`${path} was changed elsewhere too; this view's text was saved over it`, true)
      return { edit: null, whole: text, theirs: null }
    }
    return { edit: ourOnTheirs, whole: applyTextEdit(current, ourOnTheirs), theirs: theirOnOurs }
  }

  async function save(text: string) {
    const edit = textEdit(base, text)
    if (!edit) return
    try {
      const { edit: inPlace, whole, theirs } = await plan(text, edit)
      let written = false
      if (inPlace) {
        try {
          await editPageFile(id, path, inPlace)
          written = true
        } catch (error) {
          if (!isNotNative(error)) console.warn(`${path} couldn't be edited in place, so it is written whole:`, error)
        }
      }
      if (!written) await writePageFile(id, path, new TextEncoder().encode(whole))
      base = whole
      if (theirs) hooks.outside?.(theirs, text)
      hooks.saved()
    } catch (error) {
      notify(`Couldn't save ${path}: ${error instanceof Error ? error.message : String(error)}`, true)
    }
  }

  function flush(): Promise<void> {
    clearTimeout(timer)
    timer = undefined
    if (waiting !== null) {
      const text = waiting
      waiting = null
      // In order: a later text never lands before an earlier one.
      writing = writing.then(() => save(text))
    }
    return writing
  }

  return {
    write(text) {
      waiting = text
      clearTimeout(timer)
      timer = setTimeout(() => void flush(), delay)
    },
    flush,
  }
}
