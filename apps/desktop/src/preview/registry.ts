// The previews by pane: each pane's session (`session.ts`) and jumps
// (`jump.ts`), made the first time anything asks for them (the strip, the
// preview, a command or the header can come first) and let go when the pane's
// preview goes. The header's status and the commands act on the focused pane's.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { openUrl } from "nsh"
import { shallowRef } from "nsh-vue"

type ShallowRef<T> = ReturnType<typeof shallowRef<T>>
import { editorBridge } from "../pane/editor-bridge"
import { previewFollow } from "../pane/prefs"
import { layout, paneContext, setViewMode, type PaneKey } from "../shell/layout"
import { sourceModeOf } from "../source/sourceMode"
import { createJumps, type Jumps } from "./jump"
import { createPreviewSession, type PreviewSession } from "./session"

export interface PanePreview {
  session: PreviewSession
  jumps: Jumps
  /** The engine the pane compiles in: set by whoever opens a page in the pane. */
  engine: ShallowRef<number>
}

/** What the preview asks of the app around it. */
export interface PreviewHooks {
  /** Opens the page a link in the preview names. */
  openPage(id: string): void
}

let hooks: PreviewHooks = { openPage: () => undefined }

/** Gives the previews the app's way to open a page (the workspace's). */
export function setPreviewHooks(next: PreviewHooks): void {
  hooks = next
}

const previews = shallowRef<Readonly<Partial<Record<PaneKey, PanePreview>>>>({})

/** Pane `key`'s preview, made if it has none yet. Not reactive: for what a component holds for its life. */
export function previewFor(key: PaneKey): PanePreview {
  const existing = previews.value[key]
  if (existing) return existing
  const engine = shallowRef(1)
  const pane = paneContext(key)
  const session = createPreviewSession({ engine: () => engine.value })
  const jumps = createJumps({
    session,
    bridge: () => editorBridge(key),
    mode: () => pane.mode,
    follow: () => previewFollow.get(),
    openPage: (id) => hooks.openPage(id),
    openUrl: (url) => void openUrl(url).catch((error: unknown) => console.warn("couldn't open", url, error)),
    showPreview: () => setViewMode("split", key),
    source: (file, offset) => sourceModeOf(key).reveal(file, offset),
    sourceOpen: () => sourceModeOf(key).open.value,
  })
  const made: PanePreview = { session, jumps, engine }
  previews.value = { ...previews.value, [key]: made }
  return made
}

/** Pane `key`'s preview while it exists (reactive), for the header and commands. */
export const previewIn = (key: PaneKey): PanePreview | null => previews.value[key] ?? null

/** The focused pane's preview (reactive). */
export const focusedPreview = (): PanePreview | null => previewIn(layout.value.focused)

/** How many views hold each pane's preview: a pane made again (blank, then its page) mounts the new view before the old one goes. */
const holders = new Map<PaneKey, number>()

/** A view of pane `key`'s preview takes hold of it (`releasePreview` lets go). */
export function holdPreview(key: PaneKey): void {
  holders.set(key, (holders.get(key) ?? 0) + 1)
}

/** A view lets go of pane `key`'s preview; it goes with its last one. */
export function releasePreview(key: PaneKey): void {
  const left = (holders.get(key) ?? 1) - 1
  holders.set(key, left)
  if (left > 0) return
  const made = previews.value[key]
  if (!made) return
  made.jumps.detach()
  made.session.dispose()
  const { [key]: _gone, ...rest } = previews.value
  previews.value = rest
}
