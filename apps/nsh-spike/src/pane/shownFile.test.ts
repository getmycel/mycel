import { expect, test } from "nsh/test"
import { formatSize } from "./fileViews"
import type { PageFileEntry } from "./pageFiles"
import { includedPaths, shownKind } from "./shownFile"

const entry = (path: string, kind: PageFileEntry["kind"]): PageFileEntry => ({ path, kind, key: `${kind}:${path}` })

test("the paths a source includes are read as written, without a leading ./", () => {
  const source = '= Book\n#include "one.typ"\n  #include "./two.typ"\n// #include "no.typ"\n#let x = include("three.typ")\n#include "one.typ"'
  expect(includedPaths(source)).toEqual(["one.typ", "two.typ"])
})

test("a file shows as blocks when it is an included .typ, else as text or as an asset", () => {
  const entries = [entry("ch.typ", "source"), entry("other.typ", "source"), entry("refs.bib", "source"), entry("logo.png", "asset")]
  expect(shownKind(null, entries, [])).toBe("main")
  expect(shownKind("ch.typ", entries, ["ch.typ"])).toBe("blocks")
  expect(shownKind("other.typ", entries, ["ch.typ"])).toBe("text")
  expect(shownKind("refs.bib", entries, ["refs.bib"])).toBe("text")
  expect(shownKind("logo.png", entries, [])).toBe("asset")
  // A file the page no longer lists says so in the asset view.
  expect(shownKind("gone.typ", entries, ["gone.typ"])).toBe("asset")
})

test("sizes read as main writes them", () => {
  expect(formatSize(0)).toBe("0 B")
  expect(formatSize(1023)).toBe("1023 B")
  expect(formatSize(1536)).toBe("2 KB")
  expect(formatSize(5 * 1024 * 1024 + 300 * 1024)).toBe("5.3 MB")
})
