// When the first pane is blank, says "No page open", or shows the starter
// (`noPage.ts`).
import { expect, test } from "nsh/test"
import { ref } from "nsh-vue"
import { useNoPage } from "./noPage"

function window(start: { pages?: boolean } = {}) {
  const hasPage = ref(false)
  const workspaceHasPages = ref(start.pages ?? false)
  const listed = ref(false)
  const loading = ref(false)
  const showsDocument = ref(false)
  const state = useNoPage({
    hasPage: () => hasPage.value,
    workspaceHasPages: () => workspaceHasPages.value,
    listed: () => listed.value,
    loading: () => loading.value,
    showsDocument: () => showsDocument.value,
  })
  return { ...state, hasPage, workspaceHasPages, listed, loading, showsDocument }
}

test("the first pane is blank until the page list and the last launch's page are read", () => {
  const w = window()
  expect(w.noPage.value).toBe(true)
  expect(w.saysNoPage.value).toBe(false)
  w.listed.value = true
  expect(w.noPage.value).toBe(true)
  w.panesWereRead()
  // An empty workspace opens on the starter.
  expect(w.noPage.value).toBe(false)
})

test("a workspace with pages says no page is open once launched, but not while one opens", () => {
  const w = window({ pages: true })
  w.listed.value = true
  w.panesWereRead()
  expect(w.saysNoPage.value).toBe(true)
  w.loading.value = true
  expect(w.noPage.value).toBe(true)
  expect(w.saysNoPage.value).toBe(false)
})

test("a window that has shown a page says no page is open once it closes, even with no pages left", () => {
  const w = window()
  w.listed.value = true
  w.panesWereRead()
  w.hasPage.value = true
  expect(w.noPage.value).toBe(false)
  w.hasPage.value = false
  expect(w.saysNoPage.value).toBe(true)
})

test("a file opened on its own, or an edited starter, is what shows", () => {
  const w = window({ pages: true })
  w.listed.value = true
  w.panesWereRead()
  w.showsDocument.value = true
  expect(w.noPage.value).toBe(false)
})
