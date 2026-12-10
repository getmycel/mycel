// The "Insert image" question: `pickImage` opens the dialog (`ImagePicker.vue`,
// mounted with the other dialogs) with the page's pictures, and resolves with the
// chosen paths, `"upload"`, or `null` when cancelled.
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { shallowRef } from "nsh-vue"

/** What the dialog answers. */
export type ImagePick = readonly string[] | "upload" | null

/** A question being asked, for `ImagePicker.vue`. */
export interface ImageAsk {
  images: readonly { path: string; url: string | undefined }[]
  answer: (pick: ImagePick) => void
}

const queue = shallowRef<readonly ImageAsk[]>([])

/** The question on screen: the first one waiting. */
export const currentImageAsk = (): ImageAsk | undefined => queue.value[0]

/** Answers the question on screen and shows the next. */
export function answerImage(pick: ImagePick): void {
  const [first, ...rest] = queue.value
  if (!first) return
  queue.value = rest
  first.answer(pick)
}

/** Shows `images` (the page's pictures) and waits for a choice. */
export function pickImage(images: readonly { path: string; url: string | undefined }[]): Promise<ImagePick> {
  return new Promise((resolve) => {
    queue.value = [...queue.value, { images, answer: resolve }]
  })
}
