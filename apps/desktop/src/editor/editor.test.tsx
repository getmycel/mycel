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
  await app.waitUntil(() => source(app).includes("#divider()"))
  await app.type("id:editor", "$$ ")
  await app.waitUntil(() => /#divider\(\)\n\n\$\s*\$/.test(source(app)))
  // The new empty block's source opens at once.
  await app.waitFor("label:Math source")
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

test("- and [ ] start a bulleted and a task list, ``` a code block", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\n- one\n\n")
  await app.waitUntil(() => source(app).includes("- one"))
  await app.type("id:editor", "[ ] todo\n\n")
  await app.waitUntil(() => source(app).includes("- [ ] todo"))
  await app.type("id:editor", "```")
  await app.keyboard.press("enter")
  await app.type("id:editor", "let x")
  await app.waitUntil(() => source(app).includes("```\nlet x\n```"))
})

test("mark shortcuts toggle bold, italic, underline, strike and code", async () => {
  const app = await atEnd()
  const marked = async (key: string, expected: string) => {
    await app.type("id:editor", "\nword")
    await app.keyboard.press("shift+home")
    await app.keyboard.press(key)
    await app.waitUntil(() => source(app).includes(expected))
    await app.keyboard.press("end")
  }
  await marked("mod+b", "*word*")
  await marked("mod+i", "_word_")
  await marked("mod+u", "#underline[word]")
  await marked("mod+shift+x", "#strike[word]")
  await marked("mod+e", "`word`")
})

test("block shortcuts make headings, lists, a quote and a code block", async () => {
  const block = async (key: string, expected: RegExp) => {
    // A fresh editor each: Enter in a list or a quote would go on with it.
    const app = await atEnd()
    await app.type("id:editor", "\nline")
    await app.keyboard.press(key)
    await app.waitUntil(() => expected.test(source(app)))
  }
  await block("mod+alt+3", /\n=== line\n/)
  await block("mod+shift+7", /\n\+ line\n/)
  await block("mod+shift+8", /\n- line\n/)
  await block("mod+shift+9", /\n- \[ \] line\n/)
  await block("mod+shift+b", /#quote\(block: true\)\[\s*line\s*\]/)
  await block("mod+alt+c", /```\nline\n```/)
})

test("Tab and Shift+Tab indent and outdent a list item, Shift+Enter breaks the line", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\n- one\ntwo")
  await app.keyboard.press("tab")
  await app.waitUntil(() => /- one\n  - two/.test(source(app)))
  await app.keyboard.press("shift+tab")
  await app.waitUntil(() => /- one\n- two/.test(source(app)))
  await app.keyboard.press("shift+enter")
  await app.type("id:editor", "more")
  await app.waitUntil(() => /- two\s?\\\n\s*more/.test(source(app)))
})

test("pasted Typst source becomes blocks; Ctrl+Shift+V pastes it as text", async () => {
  const app = await open("./fixture/EditorApp.tsx", { ...DESKTOP, clipboard: "some *plain* text" })
  await app.waitFor("id:source")
  await app.press("Hello")
  await app.keyboard.press("mod+end")
  await app.keyboard.press("enter")
  await app.paste("id:editor", { text: "== Pasted\n\n- one\n- two" })
  await app.waitUntil(() => source(app).includes("== Pasted\n\n- one\n- two"))
  await app.keyboard.press("enter")
  await app.keyboard.press("enter")
  await app.keyboard.press("mod+shift+v")
  await app.waitUntil(() => source(app).includes("some \\*plain\\* text"))
})

test("a typed call closes the menu and becomes a block when the caret leaves; one undo gives the text back", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\n#line(length: 30%)")
  await app.waitUntil(() => source(app).includes("#line(length: 30%)"))
  expect(app.count("id:slash-menu")).toBe(0)
  // Still text while the caret is in it.
  expect(source(app)).toContain("\\#line")
  await app.keyboard.press("enter")
  await app.waitUntil(() => /\n#line\(length: 30%\)\n/.test(source(app)))
  await app.keyboard.press("mod+z")
  await app.waitUntil(() => source(app).includes("\\#line(length: 30%)"))
})

test("typed styling calls become marks, other inline calls Typst atoms", async () => {
  const app = await atEnd()
  // Each rule runs as its closing key goes in: typed in pieces, as a person types.
  for (const piece of ["\nsay #text(purple)[hi]", " and #emoji.face ", "ok"]) await app.type("id:editor", piece)
  await app.waitUntil(() => source(app).includes("say #text(purple)[hi] and #emoji.face ok"))
  expect(app.texts().some((t) => t === "#emoji.face")).toBe(true)
})

test("Enter edits a selected atom, Ctrl+Enter finishes, Escape cancels, Backspace in it empty removes it", async () => {
  const app = await atEnd()
  // `$$ ` makes display math with its source open at once (main's "starts in edit mode").
  await app.type("id:editor", "\n$$ ")
  await app.waitUntil(() => /\$\s*\$/.test(source(app)))
  await app.waitFor("label:Math source")
  await app.type("label:Math source", "x^2")
  await app.waitUntil(() => source(app).includes("$ x^2 $"))
  await app.keyboard.press("mod+enter")
  await app.waitUntil(() => app.count("label:Math source") === 0)
  await app.type("id:editor", "after")
  await app.waitUntil(() => source(app).includes("$ x^2 $\n\nafter"))
  // A press on it opens it too; Escape puts back what it opened with.
  await app.press("label:Edit $ x^2 $")
  await app.waitFor("label:Math source")
  await app.type("label:Math source", "+1")
  await app.waitUntil(() => source(app).includes("$ +1x^2 $"))
  await app.keyboard.press("escape")
  await app.waitUntil(() => source(app).includes("$ x^2 $") && app.count("label:Math source") === 0)
  // Emptied, Backspace removes the block.
  await app.keyboard.press("enter")
  await app.waitFor("label:Math source")
  await app.clear("label:Math source")
  await app.keyboard.press("backspace")
  await app.waitUntil(() => !source(app).includes("$") && source(app).includes("after"))
})

test("inline math edits in its field key after key, and Enter writes it", async () => {
  const app = await atEnd()
  // The rule runs as its closing `$` goes in: typed in two pieces.
  await app.type("id:editor", "\nArea $x^2$")
  await app.type("id:editor", " done")
  await app.press("label:Edit $x^2$")
  await app.waitFor("label:Math source")
  // Each key leaves the field open (a write per key laid the line out again and closed it).
  await app.type("label:Math source", "+1")
  await app.keyboard.press("backspace")
  expect(app.value("label:Math source")).toBe("x^2+")
  await app.keyboard.press("backspace")
  await app.type("label:Math source", "+2")
  await app.keyboard.press("enter")
  await app.waitUntil(() => source(app).includes("Area $x^2+2$ done") && app.count("label:Math source") === 0)
  // Escape closes the field and keeps the source it opened with.
  await app.press("label:Edit $x^2+2$")
  await app.waitFor("label:Math source")
  await app.type("label:Math source", "9")
  await app.keyboard.press("escape")
  await app.waitUntil(() => app.count("label:Math source") === 0)
  expect(source(app)).toContain("Area $x^2+2$ done")
})

test("a press on a call edits it as raw Typst; Escape puts its source back", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\n#line(length: 30%)")
  await app.keyboard.press("enter")
  await app.waitUntil(() => /\n#line\(length: 30%\)\n/.test(source(app)))
  await app.press("label:Edit #line(length: 30%)")
  // A raw Typst block now, its field open on the call.
  await app.waitFor("label:Typst source")
  expect(app.value("label:Typst source")).toBe("#line(length: 30%)")
  // Any Typst goes in, not only a call.
  await app.type("label:Typst source", "#v(1pt)\n")
  await app.waitUntil(() => source(app).includes("#v(1pt)\n#line(length: 30%)"))
  await app.keyboard.press("escape")
  await app.waitUntil(() => !source(app).includes("#v(1pt)") && source(app).includes("#line(length: 30%)") && app.count("label:Typst source") === 0)
})

test("a press on a raw #table(..) the table block holds opens it as a table", async () => {
  const app = await atEnd()
  // A raw Typst block whose source is written as a table (a call turned raw, then edited).
  await app.type("id:editor", "\n#line()")
  await app.keyboard.press("enter")
  await app.waitUntil(() => /\n#line\(\)\n/.test(source(app)))
  await app.press("label:Edit #line()")
  await app.waitFor("label:Typst source")
  await app.clear("label:Typst source")
  await app.type("label:Typst source", "#table(columns: 2, [a], [b])")
  await app.keyboard.press("mod+enter")
  await app.waitUntil(() => source(app).includes("#table(columns: 2, [a], [b])"))
  await app.press("label:Edit #table(columns: 2, [a], [b])")
  // A table block: its cells are text in the editor, the caret in the first.
  await app.waitUntil(() => app.count("label:Edit #table(columns: 2, [a], [b])") === 0)
  await app.keyboard.press("end")
  await app.type("id:editor", "x")
  await app.waitUntil(() => /\[ax\]/.test(source(app)))
})

test("colour, highlight and the other call marks show in the editor", async () => {
  const app = await atEnd()
  for (const piece of ["\nA #text(purple)[violet]", " B #text(rgb(\"#1e88e5\"))[sky]", " C #highlight[lit]", " D #smallcaps[caps]", " x"]) {
    await app.type("id:editor", piece)
  }
  await app.waitUntil(() => source(app).includes("#smallcaps[caps]"))
  expect(app.spanStyle("id:editor >> text:violet").color.toLowerCase()).toContain("b10dc9")
  expect(app.spanStyle("id:editor >> text:sky").color.toLowerCase()).toContain("1e88e5")
  expect((app.spanStyle("id:editor >> text:lit").backgroundColor ?? "").toLowerCase()).toContain("fffd11")
})

test("the format bubble's colour menu colours the selection, None takes it off", async () => {
  const app = await atEnd()
  await app.type("id:editor", "\nword")
  await app.keyboard.press("shift+home")
  await app.waitFor("id:format:color")
  await app.press("id:format:color")
  await app.press("purple")
  await app.waitUntil(() => source(app).includes("#text(purple)[word]"))
  expect(app.spanStyle("id:editor >> text:word").color.toLowerCase()).toContain("b10dc9")
  await app.press("id:format:color")
  await app.press("None")
  await app.waitUntil(() => /\n\nword\n$/.test(source(app)))
})

test("Ctrl + and Ctrl − zoom the editor's text, Ctrl 0 puts it back", async () => {
  const app = await atEnd()
  const size = (text: string) => Math.round(app.spanStyle(`id:editor >> text:${text}`).fontSize * 10) / 10
  expect(size("Hello")).toBe(16)
  await app.keyboard.press("mod+=")
  await app.waitUntil(() => size("Hello") === 17.6)
  expect(size("Notes")).toBe(33)
  await app.keyboard.press("mod+-")
  await app.keyboard.press("mod+-")
  await app.waitUntil(() => size("Hello") === 14.4)
  await app.keyboard.press("mod+0")
  await app.waitUntil(() => size("Hello") === 16)
})
