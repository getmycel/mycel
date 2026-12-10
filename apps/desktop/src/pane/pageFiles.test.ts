import { expect, test } from "nsh/test"
import { pageFileEntries } from "./pageFiles"

test("the rail lists a page's files without main.typ, sources by path and assets by path and size", () => {
  const rows = pageFileEntries([
    { path: "main.typ", kind: "source", size: 10 },
    { path: "ch1.typ", kind: "source", size: 20 },
    { path: "assets/photo.png", kind: "asset", size: 3000 },
  ])
  expect(rows).toEqual([
    { path: "ch1.typ", kind: "source", key: "source:ch1.typ" },
    { path: "assets/photo.png", kind: "asset", key: "asset:assets/photo.png:3000" },
  ])
})
