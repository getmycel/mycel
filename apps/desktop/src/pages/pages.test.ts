// The open page's writes, against fake Rust calls: document attributes (the
// template) are written apart from the blocks, before them, and only when
// they changed.
import { expect, test } from "nsh/test"
import type { Page } from "mycel-native"
import type { DocAttrs } from "../editor/frontmatter/docAttr"
import { NotNative } from "../native/not-native"
import { usePages, type PagesIo } from "./pages"

const TEMPLATE = { package: "@preview/charged-ieee:0.1.4", name: "ieee", args: [] }
const doc = (attrs: Record<string, unknown> | null, text = "Hi") =>
  JSON.stringify({ type: "doc", ...(attrs ? { attrs } : {}), content: [{ type: "paragraph", content: [{ type: "text", text }] }] })

/** A page store in memory: what was written, in order. */
function fakeIo(writeAttrs?: (attrs: DocAttrs) => Promise<void>) {
  const calls: string[] = []
  const io: PagesIo = {
    open: async (id) => ({ id, title: "P", blocks: doc({ template: TEMPLATE }), source: "", files: [] }) satisfies Page,
    check: () => null,
    edit: (_id, blocks) => {
      calls.push(`edit ${JSON.parse(blocks).content[0].content[0].text}`)
      return "typst"
    },
    close: (id) => void calls.push(`close ${id}`),
    writeAttrs: (_id, attrs) => {
      calls.push(`attrs ${JSON.stringify(attrs)}`)
      return writeAttrs ? writeAttrs(attrs) : Promise.resolve()
    },
  }
  return { io, calls }
}

async function opened(io: PagesIo) {
  const pages = usePages({}, io)
  await pages.open("p1")
  pages.ready(doc({ template: TEMPLATE }))
  return pages
}

test("an edit that changes the template writes it before the blocks; one that doesn't writes only the blocks", async () => {
  const { io, calls } = fakeIo()
  const pages = await opened(io)
  pages.edit(doc({ template: TEMPLATE }, "one"))
  pages.flush()
  expect(calls).toEqual(["edit one"])
  const next = { ...TEMPLATE, args: [{ name: "title", value: "[A]" }] }
  pages.edit(doc({ template: next, defaultTemplateArgs: [] }, "two"))
  pages.flush()
  expect(calls.slice(1)).toEqual([`attrs ${JSON.stringify({ template: next, defaultTemplateArgs: [] })}`, "edit two"])
  // Taken away: written as null.
  pages.edit(doc(null, "three"))
  pages.flush()
  expect(calls.slice(3)).toEqual([`attrs ${JSON.stringify({ template: null, defaultTemplateArgs: null })}`, "edit three"])
})

test("until Rust writes attributes, the blocks are still written and no error shows", async () => {
  const { io, calls } = fakeIo(() => Promise.reject(new NotNative("workspace.writePageAttrs")))
  const pages = await opened(io)
  pages.edit(doc(null, "one"))
  pages.flush()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(calls).toEqual([`attrs ${JSON.stringify({ template: null })}`, "edit one"])
  expect(pages.error.value).toBe(null)
  // Not asked again for the same attributes.
  pages.edit(doc(null, "two"))
  pages.flush()
  expect(calls.slice(2)).toEqual(["edit two"])
})

test("a failed attribute write shows and is tried again with the next edit", async () => {
  let fail = true
  const { io, calls } = fakeIo(() => (fail ? Promise.reject(new Error("disk full")) : Promise.resolve()))
  const pages = await opened(io)
  pages.edit(doc(null, "one"))
  pages.flush()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(pages.error.value).toContain("disk full")
  fail = false
  pages.edit(doc(null, "two"))
  pages.flush()
  expect(calls.slice(2)).toEqual([`attrs ${JSON.stringify({ template: null })}`, "edit two"])
})

test("a page another device changed opens again once typing pauses, its pending edit written first", async () => {
  const { io, calls } = fakeIo()
  let opens = 0
  const open = io.open
  io.open = (id, engine) => {
    opens++
    return open(id, engine)
  }
  const pages = usePages({ reloadIdle: 40 }, io)
  await pages.open("p1")
  pages.ready(doc({ template: TEMPLATE }))
  const generation = pages.generation.value

  // Another page changed: nothing happens.
  pages.remoteChanged("p2")
  // Typing goes on: the reopen waits for a pause.
  pages.edit(doc({ template: TEMPLATE }, "one"))
  pages.remoteChanged("p1")
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(opens).toBe(1)
  await new Promise((resolve) => setTimeout(resolve, 80))
  expect(opens).toBe(2)
  expect(calls).toEqual(["edit one", "close p1"])
  expect(pages.generation.value).toBe(generation + 1)
})

test("a page opened again for another device's change stays shown, taking no edits, until it is back", async () => {
  const { io, calls } = fakeIo()
  let release = () => {}
  const open = io.open
  const pages = usePages({ reloadIdle: 0 }, io)
  await pages.open("p1")
  pages.ready(doc({ template: TEMPLATE }))
  const shown: (string | null)[] = []
  io.open = async (id, engine) => {
    await new Promise<void>((resolve) => (release = resolve))
    return open(id, engine)
  }

  pages.remoteChanged("p1")
  await new Promise((resolve) => setTimeout(resolve, 10))
  shown.push(pages.page.value?.id ?? null)
  pages.edit(doc({ template: TEMPLATE }, "lost"))
  release()
  await new Promise((resolve) => setTimeout(resolve, 10))
  shown.push(pages.page.value?.id ?? null)

  expect(shown).toEqual(["p1", "p1"])
  expect(calls).toEqual(["close p1"])
})


test("a page says it is loading until it is open or closed, a failed open included", async () => {
  const { io } = fakeIo()
  const pages = usePages({}, io)
  expect(pages.loading.value).toBe(false)
  const opening = pages.open("p1")
  expect(pages.loading.value).toBe(true)
  await opening
  expect(pages.loading.value).toBe(false)
  expect(pages.page.value?.id).toBe("p1")

  void pages.open("p2")
  pages.close()
  expect(pages.loading.value).toBe(false)

  const failing = usePages({}, { ...io, open: () => Promise.reject(new Error("gone")) })
  await failing.open("p3")
  expect(failing.loading.value).toBe(false)
  expect(failing.page.value).toBe(null)
})
