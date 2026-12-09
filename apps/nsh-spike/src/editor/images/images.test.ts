import { createRichEditor, setTextSelection } from "nsh/base"
import { expect, test } from "nsh/test"
import { Typst } from "mycel-native"
import { topBlocks } from "../blocks"
import { mycelExtensions } from "../schema"
import { answerImage, currentImageAsk } from "./imagePicker"
import { imageItem, type ImagePorts } from "./items"
import { freeAssetPath, imageDataUrl, imagePaths } from "./pageImages"

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function editorWithQuery() {
  const editor = createRichEditor({ extensions: mycelExtensions(), content: Typst.toBlocks("= Notes\n\n/image\n"), format: "json" })
  const last = topBlocks(editor.getJSON()).at(-1)!
  editor.run(setTextSelection(last.to - 1))
  return { editor, range: { from: last.from + 1, to: last.to - 1 } }
}
const sources = (editor: ReturnType<typeof editorWithQuery>["editor"]) => Typst.toTypst(JSON.stringify(editor.getJSON()))

function ports(over: Partial<ImagePorts> = {}): ImagePorts & { stored: string[] } {
  const stored: string[] = []
  return {
    list: () => Promise.resolve([]),
    urls: (_id, paths) => Promise.resolve(paths.map((path) => ({ path, url: undefined }))),
    pick: () => Promise.resolve([{ name: "cat.png", data: new Uint8Array([1]) }]),
    store: (_id, files) => Promise.resolve(files.map((f) => (stored.push(f.name), `assets/${f.name}`))),
    stored,
    ...over,
  }
}

test("a page's pictures are its image files; a new one gets a free name under assets/", () => {
  expect(imagePaths(["main.typ", "assets/a.PNG", "refs.bib", "b.svg"])).toEqual(["assets/a.PNG", "b.svg"])
  expect(freeAssetPath("cat.png", new Set())).toBe("assets/cat.png")
  expect(freeAssetPath("cat.png", new Set(["assets/cat.png", "assets/cat-2.png"]))).toBe("assets/cat-3.png")
  expect(freeAssetPath("../../etc/pic one.jpg", new Set())).toBe("assets/pic one.jpg")
  expect(imageDataUrl("a.png", new Uint8Array([104, 105]))).toBe("data:image/png;base64,aGk=")
  expect(imageDataUrl("a.svg", new Uint8Array([104]))).toMatch(/^data:image\/svg\+xml;base64,/)
})

test("Image with no pictures on the page goes straight to the file dialog and inserts what it stored", async () => {
  const { editor, range } = editorWithQuery()
  const p = ports()
  imageItem({ pageId: () => "p1", report: () => undefined }, p).run!(editor, range, { suppress() {} })
  expect(sources(editor)).not.toContain("/image")
  await settle()
  expect(p.stored).toEqual(["cat.png"])
  expect(sources(editor)).toContain('#image("assets/cat.png")')
})

test("Image with pictures asks which one; choosing inserts it, Upload new… stores more, cancelling does nothing", async () => {
  const p = ports({ list: () => Promise.resolve(["assets/a.png", "assets/b.png"]) })
  const item = (editor: ReturnType<typeof editorWithQuery>["editor"], range: { from: number; to: number }) =>
    imageItem({ pageId: () => "p1", report: () => undefined }, p).run!(editor, range, { suppress() {} })

  const one = editorWithQuery()
  item(one.editor, one.range)
  await settle()
  expect(currentImageAsk()?.images.map((i) => i.path)).toEqual(["assets/a.png", "assets/b.png"])
  answerImage(["assets/b.png"])
  await settle()
  expect(sources(one.editor)).toContain('#image("assets/b.png")')

  const two = editorWithQuery()
  item(two.editor, two.range)
  await settle()
  answerImage("upload")
  await settle()
  expect(sources(two.editor)).toContain('#image("assets/cat.png")')

  const three = editorWithQuery()
  item(three.editor, three.range)
  await settle()
  answerImage(null)
  await settle()
  expect(sources(three.editor)).not.toContain("#image")
})

test("a page that isn't there, or files that can't be stored, are said, not lost silently", async () => {
  const said: string[] = []
  const none = editorWithQuery()
  imageItem({ pageId: () => null, report: (m) => said.push(m) }, ports()).run!(none.editor, none.range, { suppress() {} })
  await settle()
  expect(said[0]).toContain("page")
  const bad = editorWithQuery()
  imageItem({ pageId: () => "p1", report: (m) => said.push(m) }, ports({ store: () => Promise.reject(new Error("disk full")) })).run!(bad.editor, bad.range, { suppress() {} })
  await settle()
  expect(said[1]).toContain("disk full")
  expect(sources(bad.editor)).not.toContain("#image")
})
