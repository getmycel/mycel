// Importing files as a page, without a window: zips unpacked (stored and
// deflated), Word and Markdown converted, the main document picked as main's
// `planImport` does, and the messages main shows.
import { expect, test } from "nsh/test"
import { deflateRawSync } from "zlib"
import { crc32, zipStored } from "../dialogs/zip"
import {
  ImportError,
  MAX_FILE_BYTES,
  convertImports,
  entryOf,
  expandZips,
  importedMessage,
  planImport,
  pathsOfUris,
  readImport,
  type Convert,
} from "./importFiles"
import { unzip } from "./unzip"

const bytes = (text: string) => new TextEncoder().encode(text)
const text = (data: Uint8Array) => new TextDecoder().decode(data)
const paths = (entries: readonly { path: string }[]) => entries.map((e) => e.path)
const noConvert: Convert = () => Promise.reject(new Error("no converter here"))

/** A one-file zip whose entry is deflated (method 8), as most zip tools write it. */
function deflatedZip(name: string, data: Uint8Array): Uint8Array {
  const packed = new Uint8Array(deflateRawSync(data))
  const nameBytes = bytes(name)
  const crc = crc32(data)
  const local = new Uint8Array(30 + nameBytes.length)
  const l = new DataView(local.buffer)
  l.setUint32(0, 0x04034b50, true)
  l.setUint16(4, 20, true)
  l.setUint16(8, 8, true)
  l.setUint32(14, crc, true)
  l.setUint32(18, packed.length, true)
  l.setUint32(22, data.length, true)
  l.setUint16(26, nameBytes.length, true)
  local.set(nameBytes, 30)
  const central = new Uint8Array(46 + nameBytes.length)
  const c = new DataView(central.buffer)
  c.setUint32(0, 0x02014b50, true)
  c.setUint16(4, 20, true)
  c.setUint16(6, 20, true)
  c.setUint16(10, 8, true)
  c.setUint32(16, crc, true)
  c.setUint32(20, packed.length, true)
  c.setUint32(24, data.length, true)
  c.setUint16(28, nameBytes.length, true)
  c.setUint32(42, 0, true)
  central.set(nameBytes, 46)
  const end = new Uint8Array(22)
  const e = new DataView(end.buffer)
  e.setUint32(0, 0x06054b50, true)
  e.setUint16(8, 1, true)
  e.setUint16(10, 1, true)
  e.setUint32(12, central.length, true)
  e.setUint32(16, local.length + packed.length, true)
  const out = new Uint8Array(local.length + packed.length + central.length + end.length)
  out.set(local, 0)
  out.set(packed, local.length)
  out.set(central, local.length + packed.length)
  out.set(end, local.length + packed.length + central.length)
  return out
}

test("a stored zip and a deflated one unpack to the bytes that went in; something else is refused", () => {
  const stored = zipStored([
    { path: "doc/", data: new Uint8Array() },
    { path: "doc/main.typ", data: bytes("= Paper") },
  ])
  expect(unzip(stored).map(({ name, data }) => [name, text(data)])).toEqual([["doc/main.typ", "= Paper"]])
  const long = "Lorem ipsum ".repeat(200)
  const deflated = unzip(deflatedZip("main.typ", bytes(long)))
  expect(text(deflated[0]!.data)).toBe(long)
  expect(() => unzip(bytes("not a zip at all, just text"))).toThrow("it isn't a zip file")
  // What `keep` refuses isn't read at all.
  expect(unzip(stored, ({ name }) => name !== "doc/main.typ")).toEqual([])
})

test("a zip is unpacked under its own name unless its files share one top folder; a .mycel file loses its manifest", async () => {
  const loose = zipStored([
    { path: "main.typ", data: bytes("= A") },
    { path: "img/a.png", data: bytes("png") },
  ])
  expect(paths(await expandZips([entryOf("paper.zip", loose)]))).toEqual(["paper/main.typ", "paper/img/a.png"])

  const wrapped = zipStored([{ path: "thesis/main.typ", data: bytes("= T") }])
  expect(paths(await expandZips([entryOf("download.zip", wrapped)]))).toEqual(["thesis/main.typ"])

  const bundle = zipStored([
    { path: "mycel.json", data: bytes("{}") },
    { path: "main.typ", data: bytes("= B") },
    { path: ".mycel/thumbnail.png", data: bytes("png") },
    { path: "node_modules/x.js", data: bytes("x") },
  ])
  expect(paths(await expandZips([entryOf("Report.mycel", bundle), entryOf("refs.bib", bytes("@a"))]))).toEqual(["Report/main.typ", "refs.bib"])
})

test("the main document is main.typ nearest the top, else the only one at the top, else the first; files outside its folder are left out", () => {
  const plan = planImport([
    entryOf("thesis/chapters/one.typ", bytes("1")),
    entryOf("thesis/main.typ", bytes("= T")),
    entryOf("thesis/refs.bib", bytes("@a")),
    entryOf("thesis/.secret", bytes("s")),
    entryOf("other/notes.txt", bytes("n")),
    entryOf("thesis/.git/HEAD", bytes("ref")),
  ])!
  expect(plan.main.path).toBe("thesis/main.typ")
  expect(plan.title).toBe("thesis")
  expect(plan.files.map((f) => f.path)).toEqual(["chapters/one.typ", "refs.bib"])
  // The hidden file, the file outside thesis/ and the .git folder.
  expect(plan.skipped).toBe(3)

  expect(planImport([entryOf("b.typ", bytes("")), entryOf("deep/a.typ", bytes(""))])!.main.path).toBe("b.typ")
  expect(planImport([entryOf("b.typ", bytes("")), entryOf("a.typ", bytes(""))])!.main.path).toBe("a.typ")
  expect(planImport([entryOf("b.typ", bytes("")), entryOf("a.typ", bytes(""))], "b.typ")!.title).toBe("b")
  expect(planImport([entryOf("notes.txt", bytes(""))])).toBeUndefined()

  const big = { path: "x/huge.mp4", size: MAX_FILE_BYTES + 1, read: async () => new Uint8Array() }
  const withBig = planImport([entryOf("x/main.typ", bytes("")), big])!
  expect(withBig.files).toEqual([])
  expect(withBig.skipped).toBe(1)
})

test("a Word or Markdown document is converted when there is no Typst; a project's README stays a file", async () => {
  const asked: { name: string; present?: readonly string[] }[] = []
  const convert: Convert = async (name, _bytes, present) => {
    asked.push({ name, present })
    return { source: `= ${name}`, files: [{ path: "media/image1.png", data: bytes("png") }], references: [], notes: ["2 footnotes left out"] }
  }
  const converted = await convertImports([entryOf("notes/post.md", bytes("# Post")), entryOf("notes/cat.png", bytes("png"))], convert)
  expect(asked).toEqual([{ name: "post.md", present: ["cat.png"] }])
  expect(converted.main).toBe("notes/post.typ")
  expect(paths(converted.entries)).toEqual(["notes/post.typ", "notes/media/image1.png", "notes/cat.png"])
  expect(converted.notes).toEqual(["2 footnotes left out"])

  const typst = await convertImports([entryOf("main.typ", bytes("= A")), entryOf("README.md", bytes("# A"))], convert)
  expect(paths(typst.entries)).toEqual(["main.typ", "README.md"])
  expect(asked.length).toBe(1)

  // `template.docx` brings a `template.typ` of its own: the document gives way.
  const own: Convert = async () => ({ source: "= Doc", files: [{ path: "template.typ", data: bytes("#let t") }], references: [], notes: [] })
  expect((await convertImports([entryOf("template.docx", bytes("PK"))], own)).main).toBe("template (document).typ")
})

test("a page exported as Typst with its files (.zip) imports back as the same page", async () => {
  // The shape `dialogs/exports.ts` writes for `export-typst` when the page has files: `<name>/main.typ` and the files under `<name>/`.
  const stem = "Paper"
  const files = [
    { path: "refs.bib", data: bytes("@book{a}") },
    { path: "img/fig.png", data: bytes("png") },
  ]
  const zip = zipStored([{ path: `${stem}/main.typ`, data: bytes("= Paper") }, ...files.map((f) => ({ path: `${stem}/${f.path}`, data: f.data }))])
  const page = await readImport([entryOf(`${stem}.zip`, zip)], noConvert)
  expect(page.title).toBe(stem)
  expect(page.source).toBe("= Paper")
  expect(page.files.map((f) => [f.path, text(f.data)])).toEqual(files.map((f) => [f.path, text(f.data)]))
  expect(page.skipped).toBe(0)
})

test("reading an import gives the page, or says why there is none, in main's words", async () => {
  const page = await readImport([entryOf("paper.zip", zipStored([{ path: "main.typ", data: bytes("= Paper") }, { path: "refs.bib", data: bytes("@a") }]))], noConvert)
  expect(page.title).toBe("paper")
  expect(page.source).toBe("= Paper")
  expect(page.files.map((f) => [f.path, text(f.data)])).toEqual([["refs.bib", "@a"]])

  const failure = async (entries: Parameters<typeof readImport>[0]) => {
    try {
      await readImport(entries, noConvert)
    } catch (error) {
      expect(error instanceof ImportError).toBe(true)
      return (error as Error).message
    }
    return "imported"
  }
  expect(await failure([entryOf("broken.zip", bytes("PK nope"))])).toBe("Couldn't read that zip: it isn't a zip file")
  expect(await failure([entryOf("a.docx", bytes("PK"))])).toBe("Couldn't convert that document: no converter here")
  expect(await failure([entryOf("notes.txt", bytes("n"))])).toBe("Nothing to import: no .typ, .docx or Markdown file there")
})

test("the message says what was kept, left out and not converted", () => {
  expect(importedMessage({ title: "paper", files: [], skipped: 0, notes: [] })).toBe("Imported paper")
  const one = [{ path: "a", data: new Uint8Array() }]
  expect(importedMessage({ title: "paper", files: one, skipped: 2, notes: ["1 comment left out"] })).toBe("Imported paper with 1 file (2 left out). 1 comment left out")
})

test("dropped file: URLs become paths; other schemes and broken ones are left out", () => {
  expect(
    pathsOfUris([
      "file:///home/me/My%20Thesis",
      "file://localhost/tmp/a.typ",
      "file:///C:/Users/me/b.typ",
      "https://example.com/c.typ",
      "file:///bad%E0%A4%A",
    ]),
  ).toEqual(["/home/me/My Thesis", "/tmp/a.typ", "C:/Users/me/b.typ"])
})
