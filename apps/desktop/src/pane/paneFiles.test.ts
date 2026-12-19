// Each pane's Files tab (`paneFiles.ts`): read when the page changes or opens
// again, and a read that a newer one overtook is dropped.
import { expect, test } from "nsh/test"
import { ref } from "nsh-vue"
import type { PaneKey } from "../shell/layout"
import type { PageFileEntry } from "./pageFiles"
import { usePaneFiles } from "./paneFiles"

const entry = (path: string) => ({ path }) as unknown as PageFileEntry

/** Reads that finish when the test says so, in any order. */
function slowLoad() {
  const pending = new Map<string, (files: readonly PageFileEntry[]) => void>()
  const asked: (string | null)[] = []
  const load = (id: string | null) => {
    asked.push(id)
    return new Promise<readonly PageFileEntry[]>((resolve) => pending.set(`${id}#${asked.length}`, resolve))
  }
  const finish = async (id: string | null, nth: number, files: readonly PageFileEntry[]) => {
    pending.get(`${id}#${nth}`)?.(files)
    await Promise.resolve()
    await Promise.resolve()
  }
  return { load, asked, finish }
}

test("each pane lists its page's files, again when its page changes or reopens", async () => {
  const pages = { a: ref<string | null>("p1"), b: ref<string | null>(null) }
  const generations = { a: ref(0), b: ref(0) }
  const { load, asked, finish } = slowLoad()
  const files = usePaneFiles({ pageOf: (key: PaneKey) => pages[key].value, generation: (key: PaneKey) => generations[key].value }, load)
  expect(asked).toEqual(["p1", null])
  await finish("p1", 1, [entry("a.png")])
  expect(files.filesA.value.map((f) => f.path)).toEqual(["a.png"])

  generations.a.value++
  await Promise.resolve()
  expect(asked).toEqual(["p1", null, "p1"])

  files.reload()
  expect(asked).toEqual(["p1", null, "p1", "p1", null])
})

test("a read that a newer one overtook is dropped", async () => {
  const page = ref<string | null>("p1")
  const { load, finish } = slowLoad()
  const files = usePaneFiles({ pageOf: (key) => (key === "a" ? page.value : null), generation: () => 0 }, load)
  page.value = "p2"
  await Promise.resolve()
  // p2's read (the third) finishes first; p1's late answer must not replace it.
  await finish("p2", 3, [entry("two.png")])
  await finish("p1", 1, [entry("one.png")])
  expect(files.filesA.value.map((f) => f.path)).toEqual(["two.png"])
})
