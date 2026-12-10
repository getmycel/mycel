// The open document: a `.typ` file on disk, or the starter page until it is
// saved. One set of commands (open, open recent, save, save as, reload) that
// the file bar, its menu and the keyboard shortcuts all call.
import { Files, Samples, type Opened, type Recent } from "mycel-native"
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { computed, ref, type Ref } from "nsh-vue"
import { notify } from "../dialogs/toasts"

/** The engine the preview compiles in, given the document's files. */
export const ENGINE = 1

/** What the user is told about the file on disk. */
export type Notice =
  | { kind: "changed"; saving: boolean } // changed by another program; `saving` when a save found it
  | { kind: "missing" } // deleted or moved by another program
  | { kind: "error"; message: string }

/** What the window does with a file the document opens. */
export interface DocumentOptions {
  /**
   * Takes an opened file as a workspace page linked to it (the window shows that
   * page): `true` when it did. Without it, or while Rust can't link pages yet, the
   * document shows the file itself.
   */
  claim?(opened: Opened): Promise<boolean>
}

export function useDocument(options: DocumentOptions = {}) {
  /** The opened file's path; `null` for the starter page. */
  const path = ref<string | null>(null)
  const title = ref("Untitled")
  const source = ref(Samples.source("sample.typ"))
  /** The source as last read or written: the document is dirty when it differs. */
  const saved = ref(source.value)
  /** Changes when another document is opened, so the editor is made again. */
  const generation = ref(0)
  const notice = ref<Notice | null>(null)
  const recent = ref<Recent[]>(Files.recent())

  const dirty = computed(() => source.value !== saved.value)

  let stopWatching: (() => void) | null = null

  /** Shows `opened` in the editor and preview, watching its file. */
  async function show(opened: Opened) {
    if (await options.claim?.(opened)) {
      recent.value = Files.recent()
      return
    }
    // The preview's engine gets the files before the page that refers to them.
    await Files.load(ENGINE, opened.path, opened.source)
    stopWatching?.()
    path.value = opened.path
    title.value = opened.title
    source.value = opened.source
    saved.value = opened.source
    notice.value = null
    generation.value++
    recent.value = Files.recent()
    stopWatching = Files.on("change", opened.path, (state) => {
      if (state === "missing") notice.value = { kind: "missing" }
      // Unsaved edits are never thrown away: ask first.
      else if (dirty.value) notice.value = { kind: "changed", saving: false }
      else void reload()
    })
  }

  /** Runs `command`, telling the user why it failed. */
  async function attempt(command: () => Promise<void>) {
    try {
      await command()
    } catch (e) {
      notice.value = { kind: "error", message: String(e) }
    }
  }

  const open = () =>
    attempt(async () => {
      const opened = await Files.openDialog()
      if (opened) await show(opened)
    })

  // A file that is gone leaves the list in Rust; a toast says so (main's
  // `notify`), as a file bar notice isn't shown over a workspace page.
  const openRecent = async (file: string) => {
    try {
      await show(Files.openRecent(file))
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e))
    } finally {
      recent.value = Files.recent()
    }
  }

  const clearRecent = () => {
    Files.clearRecent()
    recent.value = []
  }

  /** Saves to the opened file; `force` overwrites a file changed on disk. */
  const save = (force = false) =>
    attempt(async () => {
      if (path.value === null) return saveAs()
      const text = source.value
      if ((await Files.save(path.value, text, force, ENGINE)) === "changed") {
        notice.value = { kind: "changed", saving: true }
        return
      }
      saved.value = text
      notice.value = null
      // The page may refer to files it didn't before.
      await Files.load(ENGINE, path.value, text)
    })

  const saveAs = () =>
    attempt(async () => {
      const opened = await Files.saveAs(source.value, title.value, path.value, ENGINE)
      if (opened) await show(opened)
    })

  /** Reads the file again, dropping unsaved edits. */
  const reload = () =>
    attempt(async () => {
      if (path.value !== null) await show(Files.reload(path.value))
    })

  return {
    path, title, source, saved, dirty, generation, notice, recent,
    open, openRecent, clearRecent, save, saveAs, reload,
    dismiss: () => (notice.value = null),
  }
}

export type Document = ReturnType<typeof useDocument>

/** What `FileNotice` reads and calls: the document, or an open file's page (`workspace/linked.ts`). */
export interface NoticeSource {
  title: Readonly<Ref<string>>
  path: Readonly<Ref<string | null>>
  notice: Readonly<Ref<Notice | null>>
  /** Load theirs: the file's content as it is on disk now. */
  reload(): unknown
  /** Keep mine with `force`: written over the file. */
  save(force?: boolean): unknown
  dismiss(): unknown
}
