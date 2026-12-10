// A .zip written in plain TypeScript, for Export's Typst source with its files
// (main's `exportArchive`, which uses fflate). Files are stored, not deflated:
// a Typst project is small text next to images that are already compressed, and
// any unzip reads it. Names are UTF-8.
//
// Plain .ts, no imports: it also runs under Bun in a check by hand.

export interface ZipEntry {
  /** The path inside the archive, with `/` between folders. */
  path: string
  data: Uint8Array
}

const TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

/** The CRC-32 of `data`, as a zip stores it. */
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of data) crc = TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** `date` as the DOS time and date words a zip header holds (2-second steps, from 1980). */
function dosTime(date: Date): { time: number; day: number } {
  const year = Math.max(1980, date.getFullYear())
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

/** A header's fields: `[offset, value, width in bytes]`, little-endian. */
type Fields = readonly (readonly [number, number, 2 | 4])[]

function header(length: number, fields: Fields, name?: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(length + (name?.length ?? 0))
  const view = new DataView(bytes.buffer)
  for (const [at, value, width] of fields) (width === 2 ? view.setUint16(at, value, true) : view.setUint32(at, value, true))
  if (name) bytes.set(name, length)
  return bytes
}

/** The archive holding `entries`, in order, each stored as it is. */
export function zipStored(entries: readonly ZipEntry[], now: Date = new Date()): Uint8Array {
  const encoder = new TextEncoder()
  const { time, day } = dosTime(now)
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    const name = encoder.encode(entry.path)
    const crc = crc32(entry.data)
    const size = entry.data.length
    // Version 2.0 stores; flag 0x0800: the name is UTF-8.
    const local = header(
      30,
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, day, 2], [14, crc, 4], [18, size, 4], [22, size, 4], [26, name.length, 2], [28, 0, 2]],
      name,
    )
    parts.push(local, entry.data)
    central.push(
      header(
        46,
        [
          [0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, time, 2], [14, day, 2], [16, crc, 4], [20, size, 4], [24, size, 4],
          [28, name.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, offset, 4],
        ],
        name,
      ),
    )
    offset += local.length + size
  }
  const directory = central.reduce((n, part) => n + part.length, 0)
  const end = header(22, [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, entries.length, 2], [10, entries.length, 2], [12, directory, 4], [16, offset, 4], [20, 0, 2]])
  const all = [...parts, ...central, end]
  const out = new Uint8Array(all.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of all) {
    out.set(part, at)
    at += part.length
  }
  return out
}
