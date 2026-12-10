// Export with Rust's real PDF, HTML and bundle calls on a compiled document (`fixture/DialogsFixture.vue`
// compiles "= Thesis" in its engine). Only the system's save dialog is stood in for: a headless run has none,
// so the bytes it would have been given are kept and read back.
import { expect, open, test } from "nsh/test"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const
const SEARCH = "label:Find a command or page"

interface Saved {
  name: string
  bytes: number[]
}
/** The app with a save dialog that keeps what it was asked to save. */
async function fixture(answer: string | null = "/tmp/saved") {
  const saved: Saved[] = []
  const app = await open("./fixture/DialogsApp.tsx", {
    ...DESKTOP,
    modules: {
      "mycel-native": {
        "Files.saveBytes": async (name: string, data: Uint8Array) => {
          saved.push({ name, bytes: Array.from({ length: Object.keys(data as object).length }, (_, i) => (data as unknown as number[])[i]!) })
          return answer
        },
      },
    },
  })
  // The fixture compiles as it starts; exporting before it settles would have no pages.
  await app.wait(300)
  return { app, saved }
}
const text = (bytes: number[]) => bytes.map((b) => String.fromCharCode(b)).join("")

async function exportFromDialog(app: Awaited<ReturnType<typeof open>>, format: string) {
  await app.press("id:export")
  await app.press(`id:export-format:${format}`)
  await app.press("id:export-go")
  await app.waitUntil(() => !app.shows("id:export-go"))
}

test("PDF is Typst's, named after the page, and the toast says so", async () => {
  const { app, saved } = await fixture()
  await exportFromDialog(app, "export-pdf")
  await app.waitFor("Exported PDF")
  expect(saved.length).toBe(1)
  expect(saved[0]!.name).toBe("Thesis.pdf")
  expect(text(saved[0]!.bytes.slice(0, 5))).toBe("%PDF-")
  expect(saved[0]!.bytes.length).toBeGreaterThan(500)
})

test("HTML is Typst's HTML export", async () => {
  const { app, saved } = await fixture()
  await exportFromDialog(app, "export-html")
  await app.waitFor("Exported HTML")
  expect(saved[0]!.name).toBe("Thesis.html")
  const html = text(saved[0]!.bytes)
  expect(html.toLowerCase()).toContain("<html")
  expect(html).toContain("Hello world.")
})

test("Typst source is the page's text as it is", async () => {
  const { app, saved } = await fixture()
  await exportFromDialog(app, "export-typst")
  await app.waitFor("Exported Typst source")
  expect(saved[0]!.name).toBe("Thesis.typ")
  expect(text(saved[0]!.bytes)).toBe("= Thesis\n\nHello world.")
})

test("a page with files exports its Typst as a .zip of <name>/main.typ and the files, and the toast says so", async () => {
  const { app, saved } = await fixture()
  await app.press("id:export-zip")
  await app.waitFor("Exported Typst source with its files (.zip)")
  expect(saved.length).toBe(1)
  expect(saved[0]!.name).toBe("Thesis.zip")
  expect(text(saved[0]!.bytes.slice(0, 2))).toBe("PK")
  const all = text(saved[0]!.bytes)
  for (const path of ["Thesis/main.typ", "Thesis/refs.bib", "Thesis/img/pic.png"]) expect(all).toContain(path)
  // The document is the page's own, never a file named main.typ.
  expect(all).toContain("= Thesis\n\nHello world.")
  expect(all).not.toContain("not the document")
})

test("a .mycel file is a zip holding main.typ and mycel.json", async () => {
  const { app, saved } = await fixture()
  await exportFromDialog(app, "export-mycel")
  await app.waitFor("Exported .mycel file")
  expect(saved[0]!.name).toBe("Thesis.mycel")
  expect(text(saved[0]!.bytes.slice(0, 2))).toBe("PK")
  const all = text(saved[0]!.bytes)
  expect(all).toContain("main.typ")
  expect(all).toContain("mycel.json")
  expect(all).toContain(".mycel/thumbnail.png")
})

test("a palette export command exports at once, without the dialog", async () => {
  const { app, saved } = await fixture()
  await app.keyboard.press("mod+p")
  await app.type(SEARCH, "export html")
  await app.keyboard.press("enter")
  await app.waitFor("Exported HTML")
  expect(saved.map((s) => s.name)).toEqual(["Thesis.html"])
})

test("cancelling the save dialog says nothing", async () => {
  const { app, saved } = await fixture(null)
  await exportFromDialog(app, "export-pdf")
  await app.wait(300)
  expect(saved.length).toBe(1)
  expect(app.texts().some((t) => t.startsWith("Exported"))).toBe(false)
  expect(app.texts().some((t) => t.startsWith("Couldn't"))).toBe(false)
})
