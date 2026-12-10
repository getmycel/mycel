// Offsets into Typst source in the three units its tools count in: UTF-8
// bytes (the compiler's diagnostics and jumps), UTF-16 code units (strings,
// the engine's highlight spans) and lines with UTF-16 columns (NSH's code
// `Editor`, as a language server counts).

/** A place in a text: a line and a UTF-16 column, both from 0 (`EditorPosition`). */
export interface TextPosition {
  line: number
  column: number
}

/** A stretch of a text between two positions (`EditorRange`). */
export interface TextRange {
  start: TextPosition
  end: TextPosition
}

/** Where each line of `text` starts, as UTF-16 offsets (`\n` ends a line; the editor's text has no `\r`). */
export function lineStarts(text: string): number[] {
  const starts = [0]
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) starts.push(i + 1)
  return starts
}

/**
 * Turns UTF-16 offsets into positions in one text, many at a time: build it
 * once per text, then ask for each offset (a binary search over the lines).
 */
export class PositionMap {
  private readonly starts: number[]

  constructor(private readonly text: string) {
    this.starts = lineStarts(text)
  }

  /** Offset `offset` (clamped to the text) as a line and column. */
  position(offset: number): TextPosition {
    const at = Math.max(0, Math.min(offset, this.text.length))
    let low = 0
    let high = this.starts.length - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (this.starts[mid]! <= at) low = mid
      else high = mid - 1
    }
    return { line: low, column: at - this.starts[low]! }
  }

  /** `[from, to)` as a range. */
  range(from: number, to: number): TextRange {
    return { start: this.position(from), end: this.position(Math.max(from, to)) }
  }

  /** Position `position` as an offset, clamped to its line and the text. */
  offset(position: TextPosition): number {
    const line = Math.max(0, Math.min(position.line, this.starts.length - 1))
    const start = this.starts[line]!
    const end = line + 1 < this.starts.length ? this.starts[line + 1]! - 1 : this.text.length
    return Math.min(start + Math.max(0, position.column), end)
  }
}

/** Where UTF-8 byte `byte` of `text` falls, as a UTF-16 offset (a byte inside a character counts as its start). */
export function utf16Offset(text: string, byte: number): number {
  let bytes = 0
  let i = 0
  while (i < text.length && bytes < byte) {
    const code = text.codePointAt(i)!
    const width = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
    if (bytes + width > byte) break
    bytes += width
    i += code >= 0x10000 ? 2 : 1
  }
  return i
}
