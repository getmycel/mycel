// Questions the app asks the user: a yes or no (`confirm`), a choice between
// two actions and cancel (`choose`), and a message with one button
// (`inform`). Each resolves with the answer; Escape and a press outside are
// `"cancel"`. Questions wait for the one before them, so a feature can ask
// without knowing what is on screen. `PromptDialog.vue` draws the first.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { shallowRef } from "nsh-vue"

/** What a question is answered with: its main action, its alternative, or nothing. */
export type Choice = "confirm" | "alternative" | "cancel"

/** A question being asked, for `PromptDialog.vue`. */
export interface Prompt {
  title: string
  message: string
  /** The main action's label ("Delete page"). */
  ok: string
  /** The cancel button's label; none for a message (`inform`). */
  cancel: string | null
  /** A third button between the two ("Don't save"). */
  alternative?: string
  /** Whether the main action destroys something: it is drawn in the danger colour. */
  danger: boolean
  answer: (choice: Choice) => void
}

const queue = shallowRef<readonly Prompt[]>([])

/** The question on screen: the first one waiting. */
export const currentPrompt = (): Prompt | undefined => queue.value[0]

/** Answers the question on screen and shows the next. */
export function answerPrompt(choice: Choice): void {
  const [first, ...rest] = queue.value
  if (!first) return
  queue.value = rest
  first.answer(choice)
}

export interface AskOptions {
  /** The cancel button's label (default "Cancel"). */
  cancel?: string
  /** A third choice between the two. */
  alternative?: string
  danger?: boolean
}

/** Asks `message`; resolves what the user chose. */
export function choose(title: string, message: string, ok: string, options: AskOptions = {}): Promise<Choice> {
  return new Promise((resolve) => {
    const prompt: Prompt = {
      title,
      message,
      ok,
      cancel: options.cancel ?? "Cancel",
      alternative: options.alternative,
      danger: options.danger ?? false,
      answer: resolve,
    }
    queue.value = [...queue.value, prompt]
  })
}

/** Asks a yes or no; `true` when the user chose `ok`. */
export async function confirm(title: string, message: string, ok: string, options: Pick<AskOptions, "cancel" | "danger"> = {}): Promise<boolean> {
  return (await choose(title, message, ok, options)) === "confirm"
}

/** Tells the user `message`; resolves once they have read it. */
export function inform(title: string, message: string, ok = "OK"): Promise<void> {
  return new Promise((resolve) => {
    const prompt: Prompt = { title, message, ok, cancel: null, danger: false, answer: () => resolve() }
    queue.value = [...queue.value, prompt]
  })
}
