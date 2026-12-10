// A compile's errors and warnings on the Typst source they point into.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { EditorDiagnostic } from "nsh/base"
import type { Problem } from "../native/engine"
import { PositionMap, utf16Offset } from "./text"

/** The page's own file in the preview's engine: what the shown text compiles as (`ext/.../preview.rs` `DOC_PATH`). */
export const DOC_FILE = "/doc.typ"

/** A compiler error or warning at a stretch of a text (UTF-16 offsets). */
export interface SourceDiagnostic {
  from: number
  to: number
  severity: "error" | "warning"
  message: string
}

/**
 * The `problems` of a compile of `compiled` that point into it (file
 * `file`), with their UTF-8 byte ranges as UTF-16 offsets of `compiled`.
 * Others (a package's, the template's) are left out.
 */
export function sourceDiagnostics(problems: readonly Problem[], compiled: string, file = DOC_FILE): SourceDiagnostic[] {
  const out: SourceDiagnostic[] = []
  for (const problem of problems) {
    if (problem.file !== file || problem.start == null || problem.end == null) continue
    const from = utf16Offset(compiled, problem.start)
    out.push({
      from,
      to: Math.max(from, utf16Offset(compiled, problem.end)),
      severity: problem.error ? "error" : "warning",
      // The compiler's hints follow the message; the underline's message is the first line.
      message: problem.message.split("\nhint: ")[0] ?? problem.message,
    })
  }
  return out
}

/** `list`, offsets into `text`, as the code editor's diagnostics (lines and columns). */
export function editorDiagnostics(list: readonly SourceDiagnostic[], text: string): EditorDiagnostic[] {
  const map = new PositionMap(text)
  return list.map((d) => ({ range: map.range(d.from, d.to), severity: d.severity, message: d.message }))
}
