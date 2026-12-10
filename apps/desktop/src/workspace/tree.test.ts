import { expect, test } from "nsh/test"
import type { PageMeta } from "../native/workspace"
import { dropMove, moveSteps, recent, spotAt, stepTarget, visibleRows, containersOf, subtreeOf, starred, openFiles, nameOf } from "./tree"

function page(id: string, parentId: string | null, order: number, extra: Partial<PageMeta> = {}): PageMeta {
  return { id, kind: "page", parentId, order, starred: false, title: id, file: null, updatedAt: order, ...extra }
}

//  a            (folder)
//    a1
//    a2
//  b
//  c
const pages: PageMeta[] = [
  page("a", null, 1, { kind: "folder" }),
  page("a1", "a", 1),
  page("a2", "a", 2),
  page("b", null, 2),
  page("c", null, 3),
]

test("closed folders hide their items, open ones show them indented", () => {
  expect(visibleRows(pages, new Set()).map((r) => r.page.id)).toEqual(["a", "b", "c"])
  const rows = visibleRows(pages, new Set(["a"]))
  expect(rows.map((r) => [r.page.id, r.depth])).toEqual([["a", 0], ["a1", 1], ["a2", 1], ["b", 0], ["c", 0]])
  expect(rows[0]!.hasChildren).toBe(true)
  expect(rows[3]!.hasChildren).toBe(false)
})

test("an item whose container is gone shows at the top, and open files stay out of the tree", () => {
  const lost = [page("x", "gone", 1), page("f", null, 2, { file: "/d/f.typ" })]
  expect(visibleRows(lost, new Set()).map((r) => r.page.id)).toEqual(["x"])
  expect(openFiles(lost).map((p) => p.id)).toEqual(["f"])
})

test("the Move commands: up, down and out apply where they can", () => {
  expect(moveSteps(pages, "b").sort()).toEqual(["down", "up"])
  expect(moveSteps(pages, "a1").sort()).toEqual(["down", "out"])
  expect(moveSteps(pages, "c")).toEqual(["up"])
  expect(stepTarget(pages, "b", "up")).toEqual({ parentId: null, beforeId: "a" })
  expect(stepTarget(pages, "b", "down")).toEqual({ parentId: null, beforeId: undefined })
  expect(stepTarget(pages, "a", "down")).toEqual({ parentId: null, beforeId: "c" })
  // Out of a folder lands right after it.
  expect(stepTarget(pages, "a1", "out")).toEqual({ parentId: null, beforeId: "b" })
})

test("a drop spot is before, inside or after a row by where in it the pointer is, and none inside the item itself", () => {
  const rows = visibleRows(pages, new Set(["a"]))
  const H = 28
  // Rows: a 0, a1 28, a2 56, b 84, c 112.
  expect(spotAt(pages, rows, "c", -5, H)).toEqual({ target: null, where: "end" })
  expect(spotAt(pages, rows, "c", 84 + 14, H)).toEqual({ target: "b", where: "inside" })
  expect(spotAt(pages, rows, "c", 84 + 2, H)).toEqual({ target: "b", where: "before" })
  expect(spotAt(pages, rows, "c", 84 + 26, H)).toBeUndefined() // after b is where c already is
  expect(spotAt(pages, rows, "b", 14, H)).toEqual({ target: "a", where: "inside" })
  // A folder can't be dropped into itself or its own items.
  expect(spotAt(pages, rows, "a", 14, H)).toBeUndefined()
  expect(spotAt(pages, rows, "a", 28 + 14, H)).toBeUndefined()
  // Into the container it is already in is no move.
  expect(spotAt(pages, rows, "a1", 14, H)).toBeUndefined()
})

test("a drop becomes a move, opening the container it went into", () => {
  expect(dropMove(pages, "c", { target: "a", where: "inside" })).toEqual({ parentId: "a", reveal: "a" })
  expect(dropMove(pages, "c", { target: "a2", where: "before" })).toEqual({ parentId: "a", beforeId: "a2" })
  expect(dropMove(pages, "c", { target: "a1", where: "after" })).toEqual({ parentId: "a", beforeId: "a2" })
  expect(dropMove(pages, "c", { target: null, where: "end" })).toEqual({ parentId: null })
})

test("starred pages are listed by title, Recent only once the tree is long, newest first", () => {
  const some = [page("z", null, 1, { starred: true }), page("m", null, 2, { starred: true }), page("q", null, 3)]
  expect(starred(some).map((p) => p.id)).toEqual(["m", "z"])
  expect(recent(some)).toEqual([])
  const many = Array.from({ length: 9 }, (_, i) => page(`p${i}`, null, i))
  expect(recent(many).map((p) => p.id)).toEqual(["p8", "p7", "p6", "p5", "p4"])
})

test("containers and subtrees", () => {
  expect(containersOf(pages, "a1")).toEqual(["a"])
  expect(containersOf(pages, "b")).toEqual([])
  expect(subtreeOf(pages, "a").map((p) => p.id).sort()).toEqual(["a", "a1", "a2"])
  expect(nameOf("/home/me/docs/main.typ")).toBe("main.typ")
})
