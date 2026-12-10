// Reading a .zip in TypeScript, for importing an exported page (main's
// `expandZips`, which uses fflate's `unzipSync`). Entries are stored or
// deflated (zlib's raw inflate); the central directory is the truth, as every
// reader takes it. ZIP64 archives, encryption and other methods are refused
// with a message for people.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { inflateRawSync } from "zlib"

/** An entry of the archive's directory, before its bytes are read. */
export interface ZipInfo {
  /** Its path in the archive, `/` between folders (a folder ends with `/`). */
  name: string
  /** Its size once unpacked, in bytes. */
  size: number
}

export interface UnzippedFile {
  name: string
  data: Uint8Array
}

const END_OF_DIRECTORY = 0x06054b50
const DIRECTORY_ENTRY = 0x02014b50
const LOCAL_HEADER = 0x04034b50
/** The end record is 22 bytes, followed by a comment of at most 65535. */
const END_SEARCH = 22 + 0xffff

function endOfDirectory(view: DataView): number {
  const last = view.byteLength - 22
  for (let at = last; at >= 0 && at >= last - END_SEARCH; at--) {
    if (view.getUint32(at, true) === END_OF_DIRECTORY) return at
  }
  throw new Error("it isn't a zip file")
}

/**
 * The files of zip `bytes`, in the order of its directory; `keep` decides from
 * an entry's name and size whether it is unpacked at all (folders are never
 * returned). Throws with a message for people when the archive can't be read.
 */
export function unzip(bytes: Uint8Array, keep: (info: ZipInfo) => boolean = () => true): UnzippedFile[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = endOfDirectory(view)
  const count = view.getUint16(end + 10, true)
  const start = view.getUint32(end + 16, true)
  if (count === 0xffff || start === 0xffffffff) throw new Error("it is a ZIP64 archive, which Mycel can't read")
  const decoder = new TextDecoder()
  const out: UnzippedFile[] = []
  let at = start
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== DIRECTORY_ENTRY) throw new Error("its directory is broken")
    const flags = view.getUint16(at + 8, true)
    const method = view.getUint16(at + 10, true)
    const packed = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    const offset = view.getUint32(at + 42, true)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength))
    at += 46 + nameLength + extraLength + commentLength

    if (name.endsWith("/") || !keep({ name, size })) continue
    if (flags & 1) throw new Error(`${name} is encrypted`)
    if (packed === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw new Error("it is a ZIP64 archive, which Mycel can't read")
    if (offset + 30 > bytes.length || view.getUint32(offset, true) !== LOCAL_HEADER) throw new Error(`${name} is broken`)
    const dataStart = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true)
    if (dataStart + packed > bytes.length) throw new Error(`${name} is cut short`)
    const stored = bytes.subarray(dataStart, dataStart + packed)
    let data: Uint8Array
    if (method === 0) data = stored.slice()
    else if (method === 8) data = new Uint8Array(inflateRawSync(stored))
    else throw new Error(`${name} is packed in a way Mycel can't read (method ${method})`)
    if (data.length !== size) throw new Error(`${name} is broken`)
    out.push({ name, data })
  }
  return out
}
