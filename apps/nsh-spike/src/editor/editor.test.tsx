// The block editor in a window (`fixture/EditorApp.tsx`), typed into as a
// person would: Typst's typing shortcuts and undoing them.
import { expect, open, test, type App } from "nsh/test"

const DESKTOP = { platform: "linux", width: 1024, height: 760 } as const
/** The document as Typst, as the fixture shows it. */
const source = (app: App) => (app.texts().find((t) => t.startsWith("source:\n")) ?? "").slice("source:\n".length)

/** The fixture with the caret at the end of its document ("= Notes", "Hello"). */
async function atEnd(): Promise<App> {
  const app = await open("./fixture/EditorApp.tsx", DESKTOP)
  await app.waitFor("id:source")
  await app.press("Hello")
  await app.keyboard.press("mod+end")
  return app
}

test("Typst typing shortcuts make headings, lists and marks", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\n== Part\n+ one\n")
  await app.waitUntil(() => source(app).includes("== Part\n\n+ one"))
  await app.keyboard.press("enter")
  await app.type("id:editor", "some *bold* and _soft_ ")
  await app.waitUntil(() => source(app).includes("some *bold* and _soft_"))
  expect(source(app)).not.toContain("\\*")
})

test("$$ and --- make display math and a divider, $x$ inline math", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\nsee $a^2$")
  await app.waitUntil(() => source(app).includes("see $a^2$"))
  expect(source(app)).not.toContain("\\$")
  await app.type("id:editor", "\n---")
  await app.waitUntil(() => source(app).includes("#line("))
  await app.type("id:editor", "$$ ")
  await app.waitUntil(() => /#line\([^\n]*\)\n\n\$\s*\$/.test(source(app)))
})

test("undo after a rule gives back the typed text", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\nz $y$")
  await app.waitUntil(() => source(app).includes("z $y$"))
  await app.keyboard.press("mod+z")
  await app.waitUntil(() => source(app).includes("z \\$y\\$"))
})

test("the empty line with the caret hints at the menus", async () => {
  const app = await atEnd()
  expect(app.texts().some((t) => t.includes("Type / for blocks"))).toBe(false)
  await app.type("id:editor", "\n")
  await app.waitUntil(() => app.texts().some((t) => t.includes("Type / for blocks, # for Typst functions")))
  await app.type("id:editor", "x")
  await app.waitUntil(() => !app.texts().some((t) => t.includes("Type / for blocks")))
})
