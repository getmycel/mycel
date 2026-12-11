import { platform } from "nsh"
import { expect, test } from "nsh/test"
import { notNative } from "./not-native"
import {
  addLocalFolder,
  ancestorsOf,
  appVersion,
  loadSetting,
  localFolders,
  removeLocalFolder,
  scanFolder,
  openFolderProject,
  writeNewInFolder,
  readProjectFile,
  readDroppedFiles,
  exportBundle,
  convertDocument,
  removeSetting,
  saveSetting,
  blockAt,
  canConvert,
  childrenOf,
  compileBlocks,
  cursorOffset,
  isNotNative,
  closeEngine,
  compile,
  compileDetails,
  previewMain,
  exportPdf,
  highlight,
  jumpFromClick,
  jumpFromCursor,
  onLibraryChanged,
  regions,
  editorRegions,
  renderSnippet,
  texts,
  setEngineFile,
  removeEngineFile,
  usedPackages,
  builtinPlugins,
  pluginManifest,
  packageFunctions,
  fontFaces,
  pageOfPath,
  linkPage,
  writePageAttrs,
  editPageFile,
  openPath,
  serialize,
  locateDiagnostics,
  NotNative,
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
  const error = await notNative("project.scanFolder").catch((e: unknown) => e)
  expect(isNotNative(error)).toBe(true)
  expect((error as NotNative).function).toBe("project.scanFolder")
})
test("a library listener starts and stops", () => {
  const stop = onLibraryChanged(() => {})
  expect(typeof stop).toBe("function")
  stop()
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

test("a folder Mycel wasn't given can't be added, scanned, opened from or written to", async () => {
  const refused = (call: Promise<unknown>) => call.then(() => "done", (e: unknown) => String(e))
  // A folder that exists but was never given to Mycel.
  const dir = platform.os === "windows" ? "C:\\Windows" : "/tmp"
  const sep = platform.os === "windows" ? "\\" : "/"
  expect(await refused(addLocalFolder(`${dir}${sep}not-picked`))).toContain("wasn't picked in Mycel")
  expect(await localFolders()).not.toContain(`${dir}${sep}not-picked`)
  await removeLocalFolder(`${dir}${sep}not-picked`)
  expect(await refused(scanFolder(dir))).toContain("isn't in a folder added to Mycel")
  expect(await refused(openFolderProject(`${dir}${sep}main.typ`))).not.toBe("done")
  expect(await refused(writeNewInFolder(dir, "x/main.typ", new Uint8Array([1])))).toContain("isn't in a folder added to Mycel")
  expect(await refused(readProjectFile(`${dir}${sep}main.typ`, "refs.bib"))).toContain("wasn't opened in Mycel")
})

test("a page exports as a .mycel file: a zip holding main.typ and its manifest", async () => {
  const out = await compile(95, "= Bundled", 300)
  expect(out.ok).toBe(true)
  const bytes = await exportBundle("= Bundled", "Bundled", null, 95)
  // A zip's local file header, and the entries' names in the clear.
  expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b])
  const text = new TextDecoder("latin1").decode(bytes)
  expect(text.includes("main.typ")).toBe(true)
  expect(text.includes("mycel.json")).toBe(true)
  await closeEngine(95)
})

test("a .docx or Markdown file converts, and an unknown format is refused", async () => {
  const doc = await convertDocument("notes.md", new TextEncoder().encode("---\ntitle: Notes\n---\n# Hello\n\n![gone](lost.png)\n"), [])
  expect(doc.title).toBe("Notes")
  expect(doc.source).toContain("= Hello")
  expect(doc.references).toEqual(["lost.png"])
  expect(doc.notes.length).toBe(1)
  expect(await convertDocument("notes.odt", new Uint8Array()).then(() => "done", (e: unknown) => String(e))).toContain("isn't a .docx or Markdown file")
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

test("a compile's details give its page sizes, includes and keys", async () => {
  const out = await compile(94, "#set page(width: 200pt, height: 100pt)\nOne\n#pagebreak()\nTwo", 300)
  expect(out.ok).toBe(true)
  const details = await compileDetails(94)
  expect(details.pageSizes).toEqual([
    { width: 200, height: 100 },
    { width: 200, height: 100 },
  ])
  expect(details.pageKeys.length).toBe(2)
  expect(details.includes).toEqual([])
  expect(details.millis).toBeGreaterThan(0)
  await closeEngine(94)
  expect(await compileDetails(94).catch((e: unknown) => String(e))).toContain("hasn't compiled yet")
})

test("a click on the preview jumps to its source, and the caret back to the page", async () => {
  const source = "#set page(width: 200pt, height: 100pt, margin: 10pt)\nHello"
  await compile(95, source, 300)
  const [point] = await jumpFromCursor(95, "/doc.typ", source.indexOf("Hello") + 1)
  expect(point?.page).toBe(0)
  const jump = await jumpFromClick(95, 0, point!.x + 1, point!.y - 2)
  expect(jump?.type).toBe("file")
  if (jump?.type === "file") expect(jump.file).toBe("/doc.typ")
  expect(await jumpFromClick(95, 7, 10, 10)).toBe(null)
  const pdf = await exportPdf(95)
  expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe("%PDF-")
  await closeEngine(95)
})

test("serialize gives each block's span in the Typst", async () => {
  const { source, spans } = await serialize(await toBlocks("= Title\n\nSome text."))
  const heading = spans.find((s) => s.path.length === 1 && s.path[0] === 0)
  expect(source.slice(heading!.start, heading!.end)).toBe("= Title")
  expect(heading!.id).toBe(null)
})

test("highlight tags Typst's tokens with UTF-16 offsets", async () => {
  const source = "😀 #let x = \"s\""
  const spans = await highlight(source)
  const seen = spans.map((s) => [source.slice(s.start, s.end), s.tag])
  expect(seen).toContainEqual(["#let", "key"])
  expect(seen).toContainEqual(["\"s\"", "str"])
})

test("regions find a block on the page, with its text and the text area", async () => {
  const source = "#set page(width: 200pt, height: 100pt, margin: 10pt)\n= Title\n\nBody text."
  await compile(96, source, 300)
  const start = source.indexOf("= Title")
  const ranges: [number, number][] = [[start, start + "= Title".length]]
  const [rects] = await regions(96, "/doc.typ", ranges)
  expect(rects?.[0]?.page).toBe(0)
  expect(rects![0]!.width).toBeGreaterThan(0)
  const found = await editorRegions(96, "/doc.typ", ranges, 2, 400, false)
  expect(found.rects[0]?.length).toBe(rects!.length)
  // Every page a block is on is drawn for crops: the preview's own page keeps its white paper.
  expect(found.pages.map((p) => p.page)).toEqual([0])
  expect(found.textArea?.pageWidth).toBe(200)
  // Each page says its size: a layout's page may be wider than the rest.
  expect(found.pages[0]?.size?.width).toBe(200)
  const [heading] = await texts(96, "/doc.typ", ranges)
  expect(heading?.text).toBe("Title")
  await closeEngine(96)
})

test("a snippet is drawn on its own as PNG pages", async () => {
  const source = "Before $x^2$ after"
  const start = source.indexOf("$")
  const pages = await renderSnippet(97, '#include "/snip.typ"', "/snip.typ", source, start, source.lastIndexOf("$") + 1, 2, 200, false)
  expect(pages.length).toBe(1)
  expect(pages[0]!.image.startsWith("data:image/png;base64,")).toBe(true)
  expect(pages[0]!.rects.length).toBeGreaterThan(0)
  await closeEngine(97)
})

test("a project file reaches the compile until it is removed", async () => {
  await setEngineFile(98, "/part.typ", new TextEncoder().encode("Included"))
  expect((await compile(98, '#include "part.typ"', 300)).ok).toBe(true)
  expect(await removeEngineFile(98, "/part.typ")).toBe(true)
  expect((await compile(98, '#include "part.typ"', 300)).ok).toBe(false)
  expect(await usedPackages(98)).toEqual([])
  await closeEngine(98)
})

test("the built-in plugins carry their manifests", async () => {
  const plugins = await builtinPlugins()
  expect(plugins.length).toBeGreaterThan(0)
  expect(plugins.every((p) => p.spec.startsWith("@mycel/"))).toBe(true)
})

test("a path no file was opened from is refused a page", async () => {
  expect(await pageOfPath("/never/opened.typ").catch((e: unknown) => String(e))).toContain("wasn't opened")
})

test("a built-in plugin's manifest and functions are found without the network", async () => {
  const [first] = await builtinPlugins()
  expect(await pluginManifest(first!.spec)).toEqual(first!)
  const functions = await packageFunctions(99, first!.spec)
  expect(functions.length).toBeGreaterThan(0)
  await closeEngine(99)
})

test("only an opened file becomes a linked page", async () => {
  expect(await linkPage("/never/opened.typ").catch((e: unknown) => String(e))).toContain("wasn't opened")
})

test("a family no engine has gives no font files", async () => {
  expect(await fontFaces("no such family at all")).toEqual([])
})

test("only a .typ or .mycel path the system hands over opens", async () => {
  expect(await openPath("/etc/passwd").catch((e: unknown) => String(e))).toContain("isn't a .typ or .mycel file")
})

test("previewMain gives the main file the last compile ran, around the page", async () => {
  await closeEngine(93)
  expect(await previewMain(93).catch((e: unknown) => String(e))).toContain("hasn't been compiled yet")
  const out = await compile(93, "= Laid out", 300)
  expect(out.ok).toBe(true)
  expect(await previewMain(93)).toContain('#include "/doc.typ"')
  await closeEngine(93)
})

// Reaches Rust's `Pages.setAttrs`: a refusal from there (the headless runner has
// no data folder, an app a page not open), never the old NotNative stub.
test("a page's attributes are written by Rust, which refuses a page it can't write", async () => {
  const refused = await writePageAttrs("never-opened", { template: null }).then(
    () => "written",
    (e: unknown) => e,
  )
  expect(isNotNative(refused)).toBe(false)
  expect(String(refused)).toMatch(/isn't open|no data folder/)
})

test("a text file's edit is made by Rust, which refuses a page it can't read", async () => {
  // Headless there is no data folder, so this only proves the facade reaches Rust (`workspace.rs` tests the edit).
  const refused = await editPageFile("never-opened", "refs.bib", { from: 0, to: 0, insert: "x" }).then(
    () => "edited",
    (e: unknown) => e,
  )
  expect(isNotNative(refused)).toBe(false)
  expect(String(refused)).toMatch(/no data folder|isn't a text file/)
})

test("dropped files are read by Rust, which refuses a relative path or one that is gone", async () => {
  const refused = (paths: string[]) =>
    readDroppedFiles(paths).then(
      () => "read",
      (e: unknown) => e,
    )
  const relative = await refused(["thesis/main.typ"])
  expect(isNotNative(relative)).toBe(false)
  expect(String(relative)).toContain("isn't a full path")
  // A full path on this platform (`/no/such` isn't one on Windows).
  const gone = platform.os === "windows" ? "C:\\no\\such\\mycel-drop.typ" : "/no/such/mycel-drop.typ"
  expect(String(await refused([gone]))).toContain("mycel-drop.typ doesn't exist any more")
})
