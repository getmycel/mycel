// The web app's side of `src/parity.rs`: reads the same workspace database
// with `yjs` and `@tiptap/y-tiptap`, the code the web and Tauri apps run,
// and checks what Rust wrote against it.
//
//   bun parity/parity.ts <the database> <the folder parity.rs wrote>
//
// A development tool, and the one place here that needs Bun: run it from
// the crate folder, with a mycel-core checkout (after `bun install` there)
// where the imports below point (they still name the old `core/` layout).
import { Database } from "bun:sqlite"
import { deepEqual } from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import * as Y from "../../../../../packages/editor/node_modules/yjs"
import { yXmlFragmentToProsemirrorJSON } from "../../../../../packages/editor/node_modules/@tiptap/y-tiptap"

const [db, dir] = process.argv.slice(2)
if (!db || !dir) throw new Error("usage: bun parity.ts <database> <folder>")
const sqlite = new Database(db, { readonly: true })
const report: { name: string; unchanged: boolean; updateBytes: number | null }[] = JSON.parse(
  readFileSync(join(dir, "report.json"), "utf8"),
)

const load = (name: string) => {
  const doc = new Y.Doc()
  const rows = sqlite.query("SELECT data FROM doc_updates WHERE name = ? ORDER BY seq").all(name) as { data: Uint8Array }[]
  for (const row of rows) Y.applyUpdate(doc, row.data)
  return doc
}

/** The formatting attribute names a fragment's texts use (`bold`, `code--AbCd1234`). */
const attributeNames = (fragment: Y.XmlFragment | Y.XmlElement, out = new Set<string>()) => {
  for (const child of fragment.toArray()) {
    if (child instanceof Y.XmlText) {
      for (const op of child.toDelta() as { attributes?: Record<string, unknown> }[]) {
        for (const key of Object.keys(op.attributes ?? {})) out.add(key)
      }
    } else if (child instanceof Y.XmlElement) attributeNames(child, out)
  }
  return out
}

let failed = 0
const check = (what: string, run: () => void) => {
  try {
    run()
    console.log(`✓ ${what}`)
  } catch (e) {
    failed++
    console.log(`✗ ${what}\n  ${(e as Error).message.split("\n").slice(0, 12).join("\n  ")}`)
  }
}

const seen = new Set<string>()
for (const page of report) {
  const doc = load(page.name)
  const fragment = doc.getXmlFragment("default")
  for (const key of attributeNames(fragment)) seen.add(key)
  const rust = JSON.parse(readFileSync(join(dir, `${page.name}.rust.json`), "utf8"))
  check(`${page.name}: Rust reads the blocks y-tiptap reads`, () => deepEqual(rust, yXmlFragmentToProsemirrorJSON(fragment)))
  check(`${page.name}: written back as read, nothing changes`, () => deepEqual(page.unchanged, true))
  const update = join(dir, `${page.name}.update.bin`)
  if (existsSync(update)) {
    Y.applyUpdate(doc, readFileSync(update))
    const expected = JSON.parse(readFileSync(join(dir, `${page.name}.expected.json`), "utf8"))
    check(`${page.name}: Rust's one-letter edit (${page.updateBytes} bytes) reads as that edit`, () =>
      deepEqual(yXmlFragmentToProsemirrorJSON(fragment), expected),
    )
  }
}

// The hashed name Rust gives a code mark is y-tiptap's.
const code = new Y.Doc()
Y.applyUpdate(code, readFileSync(join(dir, "code-mark.bin")))
const rustCode = [...attributeNames(code.getXmlFragment("default"))]
const webCode = [...seen].filter((key) => key.startsWith("code--"))
console.log(`code marks: Rust names ${rustCode.join(", ")}; the workspace has ${webCode.join(", ") || "none"}`)
if (webCode.length) check("a code mark's hashed name is y-tiptap's", () => deepEqual(webCode.includes(rustCode[0]!), true))

console.log(failed ? `${failed} failed` : "all passed")
process.exit(failed ? 1 : 0)
