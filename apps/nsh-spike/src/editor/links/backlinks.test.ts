import { expect, test } from "nsh/test"
import { notNative } from "../../native/not-native"
import type { PageMeta } from "../../native/workspace"
import { backlinksTitle, createBacklinks } from "./backlinks"

const page = (id: string, title: string): PageMeta => ({ id, kind: "page", parentId: null, order: 0, starred: false, title, file: null }) as PageMeta
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

test("the title counts the pages", () => {
  expect(backlinksTitle(1)).toBe("Linked from 1 page")
  expect(backlinksTitle(3)).toBe("Linked from 3 pages")
})

test("the pages linking to a page are listed, without the page itself", async () => {
  const links = createBacklinks(() => "a", () => Promise.resolve([page("b", "B"), page("a", "A")]))
  await settle()
  expect(links.pages.value.map((p) => p.id)).toEqual(["b"])
})

test("a page with no id, or a build without the index call, lists nothing", async () => {
  const none = createBacklinks(() => null, () => Promise.reject(new Error("not called")))
  await settle()
  expect(none.pages.value).toEqual([])
  const stub = createBacklinks(() => "a", () => notNative("workspace.linkedFrom"))
  await settle()
  expect(stub.pages.value).toEqual([])
})
