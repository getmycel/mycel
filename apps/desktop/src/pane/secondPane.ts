// The second pane: it shows the page the first shows (a mirror: Rust opens one
// document per page, with no count of who has it), or a page of its own,
// opened here on its own engine. `pageIn("b")` says which page it wants; edits
// in a mirror are carried to the first pane's editor (`sync.ts`) and written
// there. Its own page saves with the window's, and closes with it.
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { computed, onUnmounted, watch } from "nsh-vue"
import { usePages, type PagesIo, type PagesState } from "../pages/pages"
import { layout, type PaneKey } from "../shell/layout"
import { editorBridge } from "./editor-bridge"
import { pageIn, secondPaneEngine } from "./panes"
import { relayEdit } from "./sync"

/** What the second pane takes from the window. */
export interface SecondPaneInputs {
  /** The first pane's open page. */
  first: Pick<PagesState, "page" | "readOnly" | "source" | "edit">
  /** The page index changed (a page was written). */
  changed(): void
  /** The first pane's page's blocks as it opened. */
  firstBlocks(): string
  /** Whether the first pane says "No page open". */
  firstSaysNoPage(): boolean
}

export function useSecondPane(inputs: SecondPaneInputs, io?: PagesIo) {
  const { first } = inputs
  const pagesB = usePages({ changed: inputs.changed, engine: secondPaneEngine }, io)
  watch(
    [() => pageIn("b"), () => first.page.value?.id ?? null, () => layout.value.split],
    ([want, shownA, split]) => {
      if (!split || want === null) pagesB.close()
      // The first pane has it: it is the one open page, this pane mirrors it.
      else if (want === shownA) pagesB.forget()
      else if (pagesB.page.value?.id !== want) void pagesB.open(want)
    },
    { immediate: true },
  )
  onUnmounted(() => pagesB.close())

  /** Whether the second pane has a page open of its own (not the first pane's). */
  const ownSide = computed(() => pagesB.page.value !== null && pagesB.page.value.id === pageIn("b"))
  /** Whether pane `key` shows a page (the second: the first's, or its own once opened). */
  const showsPage = (key: PaneKey) => {
    if (key === "a") return !inputs.firstSaysNoPage()
    const want = pageIn("b")
    return want !== null && (ownSide.value || (first.page.value !== null && first.page.value.id === want))
  }
  /** The page pane `key` shows. */
  const pageOf = (key: PaneKey) => (key === "b" && ownSide.value ? pagesB.page.value : first.page.value)
  /** The page whose files pane `key`'s rail lists: its own, or (the second pane) the first's while it mirrors it. */
  const filesPageOf = (key: PaneKey): string | null => {
    if (key === "a") return first.page.value?.id ?? null
    if (ownSide.value) return pagesB.page.value?.id ?? null
    const want = pageIn("b")
    return want !== null && want === first.page.value?.id ? want : null
  }
  /** What the second pane's editor starts from: its own page's blocks, or the first pane's as they are now. Read when the editor is made, not cached: the bridge's blocks are not reactive, and a cached read would keep an older document. */
  const sideBlocks = () => (ownSide.value ? (pagesB.page.value?.blocks ?? "") : (editorBridge("a")?.blocks() ?? inputs.firstBlocks()))
  /** The second pane's page's source (the preview's). */
  const sourceOfB = computed(() => (ownSide.value ? pagesB.source.value : first.source.value))
  /** Both editors can take another pane's edits (`setBlocks`), so a mirror may edit the page too. */
  const mirrors = computed(() => !!editorBridge("a")?.setBlocks && !!editorBridge("b")?.setBlocks)
  /** Whether the second pane's editor takes edits. */
  const sideEditable = computed(() => (ownSide.value ? pagesB.readOnly.value === null : first.readOnly.value === null && mirrors.value))
  /** A second pane's edit: written to its own page, or carried to the first pane's editor and written there. */
  const sideChange = (blocks: string) => (ownSide.value ? pagesB.edit(blocks) : relayEdit("b", blocks, first.edit))

  return { pagesB, ownSide, showsPage, pageOf, filesPageOf, sideBlocks, sourceOfB, sideEditable, sideChange }
}
