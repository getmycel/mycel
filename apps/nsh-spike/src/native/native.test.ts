import { expect, test } from "nsh/test"
import {
  addLocalFolder,
  ancestorsOf,
  appVersion,
  loadSetting,
  localFolders,
  removeLocalFolder,
  removeSetting,
  saveSetting,
  blockAt,
  canConvert,
  childrenOf,
  compileBlocks,
  cursorOffset,
  isNotNative,
  jumpFromClick,
  locateDiagnostics,
  NotNative,
  onPagesChanged,
  parseBlocks,
  parseTemplateCatalog,
  recentPages,
  stringifyBlocks,
  toBlocks,
  toDiagnostics,
  toTypst,
  type PageMeta,
} from "./index"

test("a stub rejects with NotNative naming the facade function", async () => {
  const error = await jumpFromClick(1, 0, 10, 10).catch((e: unknown) => e)
  expect(isNotNative(error)).toBe(true)
  expect((error as NotNative).function).toBe("engine.jumpFromClick")
})

test("a listener stub throws NotNative at once", () => {
  expect(() => onPagesChanged(() => {})).toThrow("workspace.onPagesChanged")
})

test("blocks go to Typst and back through the facade", async () => {
  const blocks = await toBlocks("= Title\n\nSome *bold* text.")
  expect(parseBlocks(blocks).type).toBe("doc")
  expect(await toTypst(blocks)).toContain("= Title")
  const again = stringifyBlocks(parseBlocks(blocks))
  expect(await toTypst(again)).toBe(await toTypst(blocks))
})

test("compileBlocks compiles a block document", async () => {
  const out = await compileBlocks(93, await toBlocks("= Hello"), 300)
  expect(out.ok).toBe(true)
  expect(out.pages.length).toBe(1)
})

test("parseBlocks refuses JSON that isn't a document", () => {
  expect(() => parseBlocks('{"type":"paragraph"}')).toThrow("not a block document")
})

test("problems become diagnostics with their hints split out", () => {
  const [d] = toDiagnostics([
    { error: true, message: "unknown variable\nhint: did you mean x?", file: "/doc.typ", start: 3, end: 5 },
  ])
  expect(d).toEqual({
    severity: "error",
    message: "unknown variable",
    hints: ["did you mean x?"],
    file: "/doc.typ",
    range: [3, 5],
  })
  expect(toDiagnostics([{ error: false, message: "w" }])[0]!.range).toBe(null)
})

test("spans locate offsets and diagnostics on the innermost block", () => {
  const spans = [
    { path: [0], id: null, start: 0, end: 20 },
    { path: [0, 1], id: null, start: 5, end: 10 },
  ]
  expect(blockAt(spans, 6)?.path).toEqual([0, 1])
  expect(blockAt(spans, 30)).toBe(undefined)
  const [located] = locateDiagnostics(
    [{ severity: "error", message: "m", hints: [], file: "/doc.typ", range: [7, 8] }],
    spans,
  )
  expect(located!.path).toEqual([0, 1])
  const source = new TextEncoder().encode("= Héllo world")
  expect(cursorOffset([{ path: [0], id: null, start: 0, end: source.length }], source, [0], "Hé")).toBe(5)
})

const page = (id: string, parentId: string | null, order: number, extra: Partial<PageMeta> = {}): PageMeta => ({
  id,
  kind: "page",
  parentId,
  order,
  starred: false,
  title: id,
  file: null,
  updatedAt: order,
  ...extra,
})

test("the tree helpers order children, recent pages and ancestors", () => {
  const pages = [page("b", null, 2), page("a", null, 1), page("c", "a", 1), page("f", null, 9, { file: "/x.typ" })]
  expect(childrenOf(pages, null).map((p) => p.id)).toEqual(["a", "b"])
  expect(recentPages(pages, 2).map((p) => p.id)).toEqual(["b", "a"])
  expect(ancestorsOf(pages, "c").map((p) => p.id)).toEqual(["a"])
})

test("the template catalog keeps each template's newest version", () => {
  const entries = parseTemplateCatalog([
    { name: "ieee", version: "0.9.2", template: {} },
    { name: "ieee", version: "0.10.0", template: { thumbnail: "t.png" } },
    { name: "lib", version: "1.0.0" },
  ])
  expect(entries.map((e) => e.spec)).toEqual(["@preview/ieee:0.10.0"])
  expect(entries[0]!.thumbnailUrl).toContain("ieee-0.10.0-small.webp")
})

test("settings round-trip as JSON and fall back when unset or rejected", async () => {
  await saveSetting("test:zoom", 1.25)
  expect(await loadSetting("test:zoom", 1)).toBe(1.25)
  expect(await loadSetting("test:zoom", "x", (v): v is string => typeof v === "string")).toBe("x")
  await removeSetting("test:zoom")
  expect(await loadSetting("test:zoom", 1)).toBe(1)
})

test("the sidebar's folders are added once and removed", async () => {
  await addLocalFolder("/tmp/a")
  await addLocalFolder("/tmp/b")
  await addLocalFolder("/tmp/a")
  expect(await localFolders()).toEqual(["/tmp/a", "/tmp/b"])
  await removeLocalFolder("/tmp/a")
  expect(await localFolders()).toEqual(["/tmp/b"])
  await removeLocalFolder("/tmp/b")
})

test("the app's version comes from nsh.json", () => {
  const version = appVersion()
  expect(version.name).toBe("Mycel")
  expect(version.version).toBe("0.1.0")
  expect(typeof version.nshVersion).toBe("string")
})

test("import formats are recognised by extension", () => {
  expect(canConvert("Report.DOCX")).toBe(true)
})
