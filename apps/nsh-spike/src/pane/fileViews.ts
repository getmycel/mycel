// What the pane's file views share (main's `AssetFileView.vue`,
// `SourceFileView.vue`, `ChapterEditor.vue`): a file's size as people read
// it, a page file's text, and a writer that saves typing after a pause.
//
// A pause in typing is saved as the one stretch that changed
// (`editPageFile`), so an edit made elsewhere meanwhile merges with it. That
// is a NotNative stub until Rust has it (NATIVE_TODO.md); until then the
// whole text is written (`writePageFile`), which replaces the file's Y.Text.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { notify } from "../dialogs/toasts"
import { isNotNative } from "../native/not-native"
import { editPageFile, readPageFile, writePageFile } from "../native/workspace"
import { textEdit } from "../source/sync"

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

/** A view's writes to one text file: the last text written after a pause, or at once by `flush`. */
export interface FileWriter {
  /** Saves `text` `SAVE_DELAY` ms from now, unless more comes first. */
  write(text: string): void
  /** Saves what is waiting now; resolves once it is written (or failed, which is said in a toast). */
  flush(): Promise<void>
}

/**
 * Writes file `path` of page `id`, which held `initial` when the view read
 * it; `saved` runs after each write that landed (the preview compiles it).
 */
export function createFileWriter(id: string, path: string, initial: string, saved: () => void, delay: number = SAVE_DELAY): FileWriter {
  /** The text the file has, as far as this view knows: what it read, then what it wrote. */
  let base = initial
  let waiting: string | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let writing: Promise<void> = Promise.resolve()

  async function save(text: string) {
    const edit = textEdit(base, text)
    if (!edit) return
    try {
      try {
        await editPageFile(id, path, edit)
      } catch (error) {
        if (!isNotNative(error)) throw error
        await writePageFile(id, path, new TextEncoder().encode(text))
      }
      base = text
      saved()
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
