// Starting a page from a template: the gallery chooses a package, this fetches
// its starter (asking which, when the package has several), and hands it to
// whoever creates pages. That is the sidebar's lane: it registers
// `useTemplateSink`, and "New from template…" is dimmed until it has.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { onUnmounted, shallowRef } from "nsh-vue"
import { hideDialog, showDialog } from "../dialogs/dialogs"
import { inform } from "../dialogs/prompt"
import { templateStarter, type TemplateChoice, type TemplateStarter } from "../native/engine"

/** What makes a page from a template's starter. */
export type TemplateSink = (starter: TemplateStarter, spec: string) => Promise<void>

const sink = shallowRef<TemplateSink | null>(null)

/** Registers who creates the page, for as long as the calling component lives. */
export function useTemplateSink(create: TemplateSink): void {
  sink.value = create
  onUnmounted(() => {
    if (sink.value === create) sink.value = null
  })
}

/** Whether a page can be made from a template now (reactive). */
export const canStartFromTemplate = (): boolean => sink.value !== null

/** A question of the starter chooser: which of a package's starters to begin with. */
export interface StarterQuestion {
  spec: string
  starters: readonly TemplateChoice[]
  answer: (entrypoint: string | null) => void
}

const question = shallowRef<StarterQuestion | null>(null)

/** The question on screen, if any (reactive). */
export const starterQuestion = (): StarterQuestion | null => question.value

/** Answers the question: the chosen starter's entrypoint, or `null` when cancelled. */
export function answerStarter(entrypoint: string | null): void {
  const asked = question.value
  question.value = null
  asked?.answer(entrypoint)
}

/** Asks which of `starters` to begin with; `null` when cancelled. */
export function chooseStarter(spec: string, starters: readonly TemplateChoice[]): Promise<string | null> {
  return new Promise((resolve) => {
    question.value = { spec, starters, answer: resolve }
  })
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/**
 * Makes a page from template `spec`: its starter, the one the user picks when
 * there are several, passed to the page-making sink. A failure is told to the
 * user (offline, a package that isn't a template).
 */
export async function startFromTemplate(spec: string): Promise<void> {
  const create = sink.value
  if (!create) return
  try {
    let starter = await templateStarter(spec)
    if (starter.starters.length > 1) {
      const entrypoint = await chooseStarter(spec, starter.starters)
      if (entrypoint === null) return
      if (entrypoint !== starter.entrypoint) starter = await templateStarter(spec, entrypoint)
    }
    await create(starter, spec)
  } catch (error) {
    await inform("New from template", `Couldn't start a page from ${spec}: ${message(error)}`)
  }
}

/**
 * The title of the page a starter makes: the starter's own name when the
 * package has several, else the package's (`@preview/charged-ieee:0.4.1` is
 * `charged-ieee`), as main's `newFromTemplate`.
 */
export function templateTitle(starter: TemplateStarter, spec: string): string {
  const chosen = starter.starters.length > 1 ? starter.starters.find((s) => s.entrypoint === starter.entrypoint)?.name : undefined
  return chosen || /^@[^/]+\/([^:]+):/.exec(spec)?.[1] || "Untitled"
}

/** The starter's files for the page: its source is the page itself, so a file named `main.typ` is left out. */
export function templateFiles(starter: TemplateStarter): { path: string; data: Uint8Array }[] {
  return starter.files.filter((file) => file.path !== "main.typ")
}

/** Opens the gallery. */
export function openGallery(): void {
  showDialog("gallery")
}

/** Closes the gallery and starts from `spec`. */
export function chooseTemplate(spec: string): void {
  hideDialog("gallery")
  void startFromTemplate(spec)
}
