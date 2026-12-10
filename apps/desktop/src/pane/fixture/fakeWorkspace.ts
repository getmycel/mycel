// The workspace's pages kept in the test's memory, for `modules` in tests that open the whole window
// (`open("../../App.tsx", …)`): the headless runner has no data folder, so Rust's `Pages` has nowhere
// to keep any. Every member the window calls is here: the index, a page opened with its files and
// the files' reads and writes. Typst's own calls stay real.

export interface FakePage {
  id: string
  title: string
  source: string
  /** The page's files by path; text under 1 MiB is a source, the rest an asset (as Rust keeps them). */
  files: Map<string, Uint8Array>
}

export interface FakeWorkspace {
  /** The members to hand to `open(…, { modules: { "mycel-native": … } })`. */
  members: Record<string, (...args: any[]) => unknown>
  pages: FakePage[]
  /** What the window asked of Rust, in order: `import Title`, `write id path`, `edit id path`, `remove id path`. */
  calls: string[]
}

const isSource = (path: string) => /\.(typ|bib|txt|csv|json|yml|yaml)$/.test(path)
const blocksOf = (source: string) => ({
  type: "doc",
  content: source
    .split("\n\n")
    .filter((part) => part.trim())
    .map((part) =>
      part.startsWith("= ")
        ? { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: part.slice(2) }] }
        : { type: "paragraph", content: [{ type: "text", text: part }] },
    ),
})

export function fakeWorkspace(start: readonly { id: string; title: string; source: string; files?: Record<string, string> }[] = []): FakeWorkspace {
  const text = (value: string) => new TextEncoder().encode(value)
  const workspace: FakeWorkspace = {
    pages: start.map((p) => ({ id: p.id, title: p.title, source: p.source, files: new Map(Object.entries(p.files ?? {}).map(([path, data]) => [path, text(data)])) })),
    calls: [],
    members: {},
  }
  const find = (id: string) => {
    const found = workspace.pages.find((p) => p.id === id)
    if (!found) throw new Error(`there is no page ${id}`)
    return found
  }
  // A stand-in that is a function answers with a promise, and `Pages.list` is synchronous in Rust: so
  // it stands in as a plain value, the one array kept up to date as pages are made.
  const index: Record<string, unknown>[] = []
  const reindex = () => {
    index.length = 0
    workspace.pages.forEach((p, i) =>
      index.push({ id: p.id, kind: "page", parentId: null, order: i + 1, starred: false, title: p.title, titleSource: "manual", file: null, createdAt: 1, updatedAt: 1 + i }),
    )
  }
  reindex()
  workspace.members = {
    "Pages.list": index as unknown as (...args: any[]) => unknown,
    "Pages.check": null as unknown as (...args: any[]) => unknown,
    "Pages.edit": "" as unknown as (...args: any[]) => unknown,
    "Pages.close": null as unknown as (...args: any[]) => unknown,
    "Pages.import": async (title: string, source: string, files: { path: string; data: Uint8Array }[]) => {
      workspace.calls.push(`import ${title}`)
      const page = { id: `fake-${workspace.pages.length + 1}`, title, source, files: new Map(files.map((f) => [f.path, f.data])) }
      workspace.pages.push(page)
      reindex()
      return page.id
    },
    "Pages.open": async (id: string) => {
      const page = find(id)
      return { id, title: page.title, blocks: JSON.stringify(blocksOf(page.source)), source: page.source, files: [...page.files.keys()] }
    },
    "Pages.files": async (id: string) => [...find(id).files].map(([path, data]) => ({ path, kind: isSource(path) ? "source" : "asset", size: Object.keys(data).length })),
    "Pages.readFile": async (id: string, path: string) => find(id).files.get(path) ?? null,
    "Pages.writeFile": async (id: string, path: string, data: Uint8Array) => {
      workspace.calls.push(`write ${id} ${path}`)
      find(id).files.set(path, data)
    },
    // As Rust's: one stretch of a text file replaced in the text as it is now; anything else refused.
    "Pages.editFile": async (id: string, path: string, from: number, to: number, insert: string) => {
      workspace.calls.push(`edit ${id} ${path}`)
      const page = find(id)
      const data = page.files.get(path)
      if (!data || !isSource(path)) throw new Error(`${path} isn't a text file of the page`)
      // A write from the window arrives as a plain object, not a Uint8Array.
      const current = new TextDecoder().decode(Uint8Array.from(Object.values(data)))
      if (from > to || to > current.length) throw new Error(`${from}..${to} isn't a stretch of ${path}'s text`)
      page.files.set(path, text(current.slice(0, from) + insert + current.slice(to)))
    },
    "Pages.removeFile": async (id: string, path: string) => {
      workspace.calls.push(`remove ${id} ${path}`)
      find(id).files.delete(path)
    },
  }
  return workspace
}
