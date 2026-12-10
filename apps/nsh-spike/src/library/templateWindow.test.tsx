// "New from template…" in the running window: the gallery's card makes a page of the starter (its
// source and its files) in the workspace and shows it. The Typst Universe's index and the starter
// are stood in for (no network here), and so is the workspace's page store (no data folder here,
// `pane/fixture/fakeWorkspace.ts`); the window, its sidebar, editor and rail are the real ones.
import { expect, open, test } from "nsh/test"
import { fakeWorkspace } from "../pane/fixture/fakeWorkspace"

// Wide enough that the editor side is clearly over the rail's 520pt fold line (1280 left it at
// 519.5pt with the sidebar and the split handle: nsh 0.9 rounds that down, 0.8 rounded it up).
const DESKTOP = { platform: "linux", width: 1400, height: 820 } as const
const INDEX = "https://packages.typst.org/preview/index.json"
const network = {
  [`GET ${INDEX}`]: {
    body: [{ name: "memo", version: "1.0.0", description: "A memo", keywords: [], categories: ["office"], template: { path: "template", entrypoint: "main.typ" } }],
  },
}
const bytes = (text: string) => new TextEncoder().encode(text)
const starter = {
  "Typst.templateStarter": async (_spec: string, entrypoint: string | null) => ({
    entrypoint: entrypoint ?? "main.typ",
    source: "= Memo starter\n\nDear reader.",
    files: [{ path: "refs.bib", data: bytes("@book{a, title={A}}") }],
    starters: [],
  }),
}

test("New from template makes a page of the starter, titled by the package, and shows it with its files", async () => {
  const workspace = fakeWorkspace([{ id: "p1", title: "Notes", source: "= Notes\n\nOld page." }])
  const app = await open("../../App.tsx", { ...DESKTOP, network, modules: { "mycel-native": { ...workspace.members, ...starter } } })
  await app.waitFor("id:page:Notes")
  await app.keyboard.press("mod+p")
  await app.type("label:Find a command or page", "new from template")
  await app.keyboard.press("enter")
  await app.waitFor("id:card:@preview/memo:1.0.0")
  await app.press("id:card:@preview/memo:1.0.0")
  // The sidebar says so, and the editor shows what the starter said (the stand-in index is a value, fixed at the start, so no row for it).
  await app.waitFor("New page from memo")
  await app.waitFor("Dear reader.")
  expect(workspace.calls).toEqual(["import memo"])
  expect(workspace.pages[1]!.source).toBe("= Memo starter\n\nDear reader.")
  // Its file is the page's: the rail lists it.
  await app.waitFor("refs.bib")
})
