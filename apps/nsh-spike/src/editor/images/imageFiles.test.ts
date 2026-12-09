import { createRichEditor } from "nsh/base"
import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { topBlocks } from "../blocks"
import { mycelExtensions } from "../schema"
import { addImageFiles, dropPosition, imageFilesOf, imageResolver, type ImageFilePorts } from "./imageFiles"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

function ports(files: Map<string, Uint8Array> = new Map()): ImageFilePorts {
  return {
    read: async (_id, path) => files.get(path) ?? null,
    store: async (_id, given) => given.map((file) => `assets/${file.name}`),
  }
}

const editorOf = (source: string) => createRichEditor({ extensions: mycelExtensions(), content: Typst.toBlocks(source), format: "json" })

test("only pictures are taken, by type or else by name", () => {
  const files = [
    { name: "a.png", mime: "image/png", data: PNG },
    { name: "notes.txt", mime: "text/plain", data: PNG },
    { name: "b.jpg", mime: "", data: PNG },
    { name: "c.bin", mime: "", data: PNG },
  ]
  expect(imageFilesOf(files).map((file) => file.name)).toEqual(["a.png", "b.jpg"])
})

test("an image's path shows as the page's file; web URLs as they are; a missing file as none", async () => {
  const resolve = imageResolver(() => "page-1", ports(new Map([["assets/a.png", PNG]])))
  expect(await resolve("assets/a.png")).toBe("data:image/png;base64,iVBORw==")
  expect(await resolve("./assets/a.png")).toBe("data:image/png;base64,iVBORw==")
  expect(await resolve("https://example.org/x.png")).toBe("https://example.org/x.png")
  expect(await resolve("assets/gone.png")).toBe(undefined)
  expect(await imageResolver(() => null, ports())("assets/a.png")).toBe(undefined)
})

test("pasted pictures are stored and go in as image blocks at the caret, other files are left", async () => {
  const editor = editorOf("Hello\n")
  const paths = await addImageFiles(editor, "page-1", [{ name: "cat.png", mime: "image/png", data: PNG }, { name: "a.txt", mime: "text/plain", data: PNG }], null, ports())
  expect(paths).toEqual(["assets/cat.png"])
  expect(Typst.toTypst(JSON.stringify(editor.getJSON()))).toContain('#image("assets/cat.png")')
})

test("dropped pictures go in after the block under the pointer", async () => {
  const editor = editorOf("One\n\nTwo\n")
  // Position 2 is inside "One" (0..5).
  const at = dropPosition(editor, 2)
  expect(at).toBe(5)
  await addImageFiles(editor, "page-1", [{ name: "cat.png", mime: "image/png", data: PNG }], at, ports())
  const source = Typst.toTypst(JSON.stringify(editor.getJSON()))
  expect(source.indexOf("One") < source.indexOf("#image")).toBe(true)
  expect(source.indexOf("#image") < source.indexOf("Two")).toBe(true)
  // Dropped where no block is: after the last one.
  expect(dropPosition(editor, null)).toBe(topBlocks(editor.getJSON()).at(-1)!.to)
})
