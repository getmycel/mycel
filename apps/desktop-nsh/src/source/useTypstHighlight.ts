// The engine's highlighting of a text as the code editor's decorations, asked
// for again after each pause in typing. Answers to older requests are dropped,
// and so is an answer for a text that changed meanwhile: the editor keeps the
// last decorations on their text through edits until the next answer.
// Without the engine's highlighter (`NotNative` while Rust lacks it), there is
// no highlighting.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { EditorDecoration } from "nsh/base"
import { onUnmounted, shallowRef, watch } from "nsh-vue"
import { highlight } from "../native/engine"
import { highlightDecorations } from "./highlight"

/** Wait this long after typing before asking the engine again. */
export const HIGHLIGHT_DELAY_MS = 60

/** `text()` highlighted (`math`: the inside of an equation), for as long as the calling component lives. */
export function useTypstHighlight(text: () => string, math = false) {
  const decorations = shallowRef<EditorDecoration[]>([])
  let timer: ReturnType<typeof setTimeout> | undefined
  let ticket = 0

  async function run(source: string) {
    const mine = ++ticket
    let spans
    try {
      spans = await highlight(source, math)
    } catch {
      return
    }
    // Typing went on meanwhile: a newer request is coming.
    if (mine !== ticket || text() !== source) return
    decorations.value = highlightDecorations(source, spans)
  }

  let first = true
  watch(
    text,
    (source) => {
      clearTimeout(timer)
      const delay = first ? 0 : HIGHLIGHT_DELAY_MS
      first = false
      timer = setTimeout(() => void run(source), delay)
    },
    { immediate: true },
  )
  onUnmounted(() => {
    clearTimeout(timer)
    ticket++
  })
  return decorations
}
