// Export (main's `ExportDialog.vue` and the export cases of `App.vue`): the
// page as a PDF, a web page, Typst source or a `.mycel` file, saved through the
// system's dialog. The dialog picks the format and remembers the last one; each
// format is also a command (the palette's `export-pdf`, …). What is exported is
// the document the owner of the engine says (`useExportTarget`).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { onUnmounted, shallowRef } from "nsh-vue"
import { exportHtml, exportPdf } from "../native/engine"
import { exportBundle, saveBytesDialog } from "../native/files"
import { isNotNative } from "../native/not-native"
import { loadSetting, saveSetting } from "../native/app"
import { register } from "../shell/commands"
import { showDialog } from "./dialogs"
import { zipStored } from "./zip"
import { notify } from "./toasts"

export type ExportFormat = "export-pdf" | "export-mycel" | "export-html" | "export-typst"

/** The formats the dialog offers, in its order, with what each is for. */
export const FORMATS: readonly { id: ExportFormat; label: string; detail: string }[] = [
  { id: "export-pdf", label: "PDF", detail: "To read, print or send." },
  {
    id: "export-mycel",
    label: "Mycel document (.mycel)",
    detail: "One file with the Typst source, its files and the packages it uses; opens in Mycel anywhere.",
  },
  { id: "export-html", label: "Web page (.html)", detail: "Typst's HTML export; page layout is left out." },
  { id: "export-typst", label: "Typst source (.typ)", detail: "Plain Typst for the typst command line; a page with files comes as a .zip." },
]

/** Where the last choice is kept: main's key and its values. */
export const EXPORT_KEY = "mycel:export-format"

export const isExportFormat = (value: unknown): value is ExportFormat => FORMATS.some((f) => f.id === value)

/** What is exported: the document of one engine. */
export interface ExportTarget {
  engineId: () => number
  /** The page's or file's title, for the saved file's name. */
  title: () => string
  /** Its Typst source now (the main document). */
  source: () => string | Promise<string>
  /** The opened file it is a working copy of, `null` for a workspace page. */
  from: () => string | null
  /** Settles a pending compile first (edit mode compiles later). */
  flush?: () => void | Promise<void>
  /** The page's files besides its main document, with their bytes; a Typst export with any is a `.zip`. */
  files?: () => readonly { path: string; data: Uint8Array }[] | Promise<readonly { path: string; data: Uint8Array }[]>
  /** Whether there is a document now (none while the window shows no page); Export is off while there isn't. */
  shows?: () => boolean
}

const target = shallowRef<ExportTarget | null>(null)

/** Registers what Export acts on, for as long as the calling component lives. */
export function useExportTarget(mine: ExportTarget): void {
  target.value = mine
  onUnmounted(() => {
    if (target.value === mine) target.value = null
  })
}

/** Whether there is a document to export (reactive). */
export const canExport = (): boolean => target.value !== null && (target.value.shows?.() ?? true)

/** A file name's stem from a title: no path characters, "Untitled" when nothing is left. */
export function fileStem(title: string): string {
  const stem = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").trim()
  return stem || "Untitled"
}

/** The last format chosen (reactive); read back from the device once at start. */
const last = shallowRef<ExportFormat>("export-pdf")
export const lastFormat = (): ExportFormat => last.value

/** Remembers `format` as the one the dialog offers next. */
export async function rememberFormat(format: ExportFormat): Promise<void> {
  last.value = format
  try {
    await saveSetting(EXPORT_KEY, format)
  } catch (error) {
    console.warn(`the export format couldn't be saved: ${String(error)}`)
  }
}

/** Reads the remembered format. */
export async function loadLastFormat(): Promise<void> {
  last.value = await loadSetting<ExportFormat>(EXPORT_KEY, "export-pdf", isExportFormat)
}

const encoder = new TextEncoder()
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/**
 * Exports the target in `format` and says so with a toast: "Exported PDF",
 * or why it couldn't. Saving is the system's dialog; cancelling it says
 * nothing. Resolves the path saved, or `null`.
 */
export async function exportAs(format: ExportFormat, doc: ExportTarget): Promise<string | null> {
  const stem = fileStem(doc.title())
  try {
    await doc.flush?.()
    let name: string
    let data: Uint8Array
    let label: string
    if (format === "export-pdf") {
      name = `${stem}.pdf`
      label = "PDF"
      data = await exportPdf(doc.engineId())
    } else if (format === "export-html") {
      name = `${stem}.html`
      label = "HTML"
      const html = await exportHtml(doc.engineId())
      if (html.html === null) throw new Error(html.diagnostics.find((d) => d.severity === "error")?.message ?? "Typst couldn't make a web page of it")
      data = encoder.encode(html.html)
    } else if (format === "export-typst") {
      const source = encoder.encode(await doc.source())
      // A page with files is a project: `<name>/main.typ` and the files at their paths, so `typst compile main.typ` works once unpacked.
      // A file named main.typ is never one of the page's (it is the document), but it must not replace it.
      const files = ((await doc.files?.()) ?? []).filter((file) => file.path !== "main.typ")
      if (files.length) {
        name = `${stem}.zip`
        label = "Typst source with its files (.zip)"
        data = zipStored([{ path: `${stem}/main.typ`, data: source }, ...files.map((file) => ({ path: `${stem}/${file.path}`, data: file.data }))])
      } else {
        name = `${stem}.typ`
        label = "Typst source"
        data = source
      }
    } else {
      name = `${stem}.mycel`
      label = ".mycel file"
      data = await exportBundle(await doc.source(), doc.title(), doc.from(), doc.engineId())
    }
    const path = await saveBytesDialog(name, data)
    if (path !== null) notify(`Exported ${label}`)
    return path
  } catch (error) {
    notify(isNotNative(error) ? "Export isn't available yet." : `Couldn't export: ${message(error)}`, true)
    return null
  }
}

/** Opens the Export dialog on the last format. */
export function openExport(): void {
  showDialog("export")
}

/**
 * Registers the export commands for the target registered now: `export` opens
 * the dialog, the others export at once (`App.vue`'s cases). Returns the
 * function that removes them.
 */
export function startExportCommands(): () => void {
  const enabled = canExport
  const stops = [
    register("export", openExport, enabled),
    ...FORMATS.map((f) =>
      register(f.id, () => {
        const doc = target.value
        if (doc && canExport()) return exportAs(f.id, doc)
      }, enabled),
    ),
  ]
  return () => stops.forEach((stop) => stop())
}
