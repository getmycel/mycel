// Whether the window's first pane has nothing to show, and whether it says so
// ("No page open"). A window that has shown a page, or whose workspace has
// pages, is for pages: closing the last one leaves "No page open", not the
// starter. Only an empty workspace opens on the starter. Until the page list
// and the page the last launch left are read, the pane is blank.
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { computed, ref, watch } from "nsh-vue"

/** What the window knows that decides whether a page is coming. */
export interface NoPageInputs {
  /** Whether the first pane has a page open. */
  hasPage(): boolean
  /** Whether the workspace has pages (not only linked files). */
  workspaceHasPages(): boolean
  /** Whether the workspace's page list was read. */
  listed(): boolean
  /** Whether a page is opening. */
  loading(): boolean
  /** Whether a file is open on its own, or the starter was edited: the pane shows that. */
  showsDocument(): boolean
}

export function useNoPage(inputs: NoPageInputs) {
  /** Whether this window has shown a page. */
  const hadPage = ref(false)
  watch(
    () => inputs.hasPage(),
    (has) => {
      if (has) hadPage.value = true
    },
    { immediate: true },
  )
  /** Whether the page the last launch left in the first pane was read (`startPanes`). */
  const panesRead = ref(false)
  const launched = computed(() => panesRead.value && inputs.listed())
  /** The first pane is for a page: it showed one, or the workspace has pages (at launch, or once sync brings them to a device that just joined). */
  const wantsPage = computed(() => hadPage.value || inputs.workspaceHasPages())
  /** The first pane has nothing to show: no page, no file opened on its own and no edited starter (while a page opens, or the window launches, it is blank; after, it says so). */
  const noPage = computed(() => !inputs.hasPage() && (wantsPage.value || !launched.value) && !inputs.showsDocument())
  /** The first pane says no page is open: the window has launched and nothing is opening. Until then its preview keeps the last page. */
  const saysNoPage = computed(() => noPage.value && launched.value && !inputs.loading())
  /** Call once the page the last launch left is read. */
  const panesWereRead = () => {
    panesRead.value = true
  }
  return { noPage, saysNoPage, panesWereRead }
}
