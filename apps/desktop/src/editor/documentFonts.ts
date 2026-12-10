// The fonts a page's template sets its headings in, taken from the engines'
// font book and registered with NSH (main's `loadDocumentFonts`), so the
// editor draws a heading in the family the preview does even when the system
// doesn't have it. Each family is asked for once per run; a family the
// engines don't have stays the system's (or the fallback).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { registerFont } from "nsh"
import { fontFaces } from "../native/engine"

const asked = new Map<string, Promise<void>>()

/** Registers the engines' faces of `family`, once; never rejects. */
export function loadDocumentFont(family: string): Promise<void> {
  const key = family.trim().toLowerCase()
  if (!key) return Promise.resolve()
  let loading = asked.get(key)
  if (!loading) {
    loading = fontFaces(key)
      .then((faces) => Promise.all(faces.map((face) => registerFont(face).catch(() => undefined))))
      .then(
        () => undefined,
        () => undefined,
      )
    asked.set(key, loading)
  }
  return loading
}
