// What the pane's file views share (main's `AssetFileView.vue`,
// `SourceFileView.vue`, `ChapterEditor.vue`): a file's size as people read
// it, a page file's text, and a writer that saves typing after a pause.
//
// A pause in typing is saved as the one stretch that changed
// (`editPageFile`), so an edit made elsewhere meanwhile merges with it. That
// is a NotNative stub until Rust has it (NATIVE_TODO.md); until then the
// whole text is written (`writePageFile`), which replaces the file's Y.Text.
// Before such a write the file is read again: a change made elsewhere since
// (Add source appending to the .bib from the other pane) is kept when it is
// away from the view's own, and handed to the view to show.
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

  /** The whole text to write for the view's `text` (`ours` from `base`), with what changed elsewhere since kept. */
  async function merged(text: string, ours: TextEdit): Promise<string> {
    const current = await readPageText(id, path)
    const theirs = current === null ? null : textEdit(base, current)
    if (current === null || !theirs) return text
    const ourOnTheirs = rebaseEdit(ours, theirs)
    const theirOnOurs = rebaseEdit(theirs, ours)
    if (!hooks.outside || !ourOnTheirs || !theirOnOurs) {
      notify(`${path} was changed elsewhere too; this view's text was saved over it`, true)
      return text
    }
    hooks.outside(theirOnOurs, text)
    return applyTextEdit(current, ourOnTheirs)
  }

  async function save(text: string) {
    const edit = textEdit(base, text)
    if (!edit) return
    try {
      try {
        await editPageFile(id, path, edit)
        base = text
      } catch (error) {
        if (!isNotNative(error)) throw error
        const whole = await merged(text, edit)
        await writePageFile(id, path, new TextEncoder().encode(whole))
        base = whole
      }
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
