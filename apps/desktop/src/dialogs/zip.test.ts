// The zip writer: the CRC against a known value, and an archive read back by its central directory
// (its names, sizes and bytes). `unzip -t` accepted an archive made by `zipStored` when it was written.
import { expect, test } from "nsh/test"
import { crc32, zipStored } from "./zip"

const text = (value: string) => new TextEncoder().encode(value)

test("the CRC-32 of 123456789 is the standard check value", () => {
  expect(crc32(text("123456789"))).toBe(0xcbf43926)
  expect(crc32(new Uint8Array())).toBe(0)
})

test("an archive lists its entries in order with their names, sizes and bytes", () => {
  const entries = [
    { path: "Thesis/main.typ", data: text("= Thesis") },
    { path: "Thesis/img/pic.png", data: new Uint8Array([137, 80, 0, 255]) },
    { path: "Thesis/émpty.txt", data: new Uint8Array() },
  ]
  const zip = zipStored(entries, new Date(2026, 11, 9, 10, 30, 20))
  const view = new DataView(zip.buffer)
  // The end record: its entry count, the directory's size and where it starts.
  const end = zip.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  expect(view.getUint16(end + 10, true)).toBe(3)
  let at = view.getUint32(end + 16, true)
  expect(at + view.getUint32(end + 12, true)).toBe(end)
  for (const entry of entries) {
    expect(view.getUint32(at, true)).toBe(0x02014b50)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const local = view.getUint32(at + 42, true)
    expect(new TextDecoder().decode(zip.slice(at + 46, at + 46 + nameLength))).toBe(entry.path)
    expect(size).toBe(entry.data.length)
    expect(view.getUint32(at + 16, true)).toBe(crc32(entry.data))
    // The local header repeats the name, and the bytes follow it.
    expect(view.getUint32(local, true)).toBe(0x04034b50)
    const start = local + 30 + view.getUint16(local + 26, true)
    expect(Array.from(zip.slice(start, start + size))).toEqual(Array.from(entry.data))
    at += 46 + nameLength
  }
  expect(at).toBe(end)
})
