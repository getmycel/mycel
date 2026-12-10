// The workspace's editor look (main's `WorkspaceSettings.editorLook`): "Like
// the template" (the default) or "Mycel's own look", where the editor's
// headings keep the template's numbers but not its font, size or colour.
// Every editor in the window follows one value: read from the workspace's
// settings when an editor first asks, and set again by whoever changes them
// (the window's workspace store, `followEditorLook`).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { shallowRef, watch } from "nsh-vue"
import type { WorkspaceSettings } from "../native/workspace"
import { workspaceSettings } from "../native/workspace"
import type { HeadingLooks } from "./headingLook"

export type EditorLook = WorkspaceSettings["editorLook"]

const look = shallowRef<EditorLook>("template")
/** Set once the settings were read or set: a read after a set must not undo it. */
let known = false
let reading: Promise<void> | undefined

/** The window's editor look. */
export function editorLook(): EditorLook {
  return look.value
}

/** Sets the window's editor look (the workspace's settings changed). */
export function setEditorLook(next: EditorLook): void {
  known = true
  if (look.value !== next) look.value = next
}

/** Reads the open workspace's look once, unless something set it first. */
export function loadEditorLook(read: () => Promise<WorkspaceSettings> = workspaceSettings): Promise<void> {
  reading ??= read()
    .then((settings) => {
      if (!known) setEditorLook(settings.editorLook)
    })
    .catch(() => {
      // No workspace (a file window, a test without a data folder): the template's look, main's default.
      // The workspace store says when the settings can't be read.
      reading = undefined
    })
  return reading
}

/** Keeps the window's look on `settings` (the workspace store's), until the returned stop. */
export function followEditorLook(settings: () => WorkspaceSettings): () => void {
  return watch(settings, (next) => setEditorLook(next.editorLook), { immediate: true })
}

/** `looks` as the editor shows them under `look`: Mycel's own keeps the numbers and drops the template's styles. */
export function looksFor(looks: HeadingLooks, current: EditorLook): HeadingLooks {
  if (current === "template") return looks
  return { headings: looks.headings.map((heading) => ({ ...heading, style: null })), bodySize: null }
}
