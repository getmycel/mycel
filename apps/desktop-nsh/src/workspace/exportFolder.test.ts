import { expect, test } from "nsh/test"
import { exportToFolder, type ExportFolderIo } from "./exportFolder"

function folderIo(picked: string | null, taken: string[] = []) {
  const written = new Map<string, string>(taken.map((path) => [path, "theirs"]))
  const io: ExportFolderIo = {
    pickFolder: async () => picked,
    writeNewInFolder: async (dir, rel, data) => {
      const path = `${dir}/${rel}`
      if (written.has(path)) return false
      written.set(path, new TextDecoder().decode(data))
      return true
    },
  }
  return { io, written }
}

test("a page exports as <name>/main.typ with its files, beside a project of the same name", async () => {
  const { io, written } = folderIo("/out", ["/out/Report/main.typ"])
  const main = await exportToFolder("Report", "= Report", [{ path: "img/a.png", data: new TextEncoder().encode("png") }], io)
  expect(main).toBe("Report 2/main.typ")
  expect(written.get("/out/Report 2/main.typ")).toBe("= Report")
  expect(written.get("/out/Report 2/img/a.png")).toBe("png")
  expect(written.get("/out/Report/main.typ")).toBe("theirs")
})

test("a cancelled folder dialog writes nothing", async () => {
  const { io, written } = folderIo(null)
  expect(await exportToFolder("Report", "= Report", [], io)).toBeUndefined()
  expect(written.size).toBe(0)
})
