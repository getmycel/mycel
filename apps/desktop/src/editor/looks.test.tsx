// What the editor shows of the last compile, with the real engine behind the
// preview (`fixture/LooksApp.tsx`).
import { expect, open, test } from "nsh/test"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const

test("headings show the number Typst gave them, in the template's font, size and colour", async () => {
  const app = await open("./fixture/LooksApp.tsx", DESKTOP)
  await app.waitFor("id:page-1")
  await app.waitUntil(() => app.texts().includes("1.1"))
  expect(app.texts()).toContain("1")
  const heading = app.spanStyle("id:editor >> text:Background")
  expect(heading.fontFamily).toBe("DejaVu Sans Mono")
  expect(heading.color.toLowerCase()).toContain("1f4e9c")
  // Typst's 16.5pt on an 11pt body is 1.5 times the editor's 16.
  expect(heading.fontSize).toBe(24)
  expect(app.spanStyle("id:editor >> text:Introduction").fontSize).toBe(30)
  // The number is in the heading's look too.
  expect(app.spanStyle("id:heading-number >> text:1.1").fontFamily).toBe("DejaVu Sans Mono")
})

test("with Mycel's own look, headings keep their numbers in the editor's own font and colour", async () => {
  const app = await open("./fixture/LooksApp.tsx", DESKTOP)
  await app.waitFor("id:page-1")
  await app.waitUntil(() => app.spanStyle("id:editor >> text:Background").fontFamily === "DejaVu Sans Mono")
  await app.press("id:fx-own-look")
  await app.waitUntil(() => app.spanStyle("id:editor >> text:Background").fontFamily !== "DejaVu Sans Mono")
  const heading = app.spanStyle("id:editor >> text:Background")
  expect(heading.color.toLowerCase()).not.toContain("1f4e9c")
  expect(app.texts()).toContain("1.1")
  expect(app.spanStyle("id:heading-number >> text:1.1").fontFamily).not.toBe("DejaVu Sans Mono")
})

test("a failed compile's error shows under the ordinary block it is in, with room left for it", async () => {
  const app = await open("./fixture/LooksApp.tsx", DESKTOP)
  await app.waitFor("id:page-1")
  await app.waitUntil(() => app.texts().includes("1.1"))
  await app.press("id:editor >> text:More text.")
  await app.keyboard.press("mod+end")
  await app.type("id:editor", "\n")
  // As main's smoke test: Typst source pasted, its call kept as code in the paragraph.
  await app.paste("id:editor", { text: "Call #nope(1) here\n\nAfter" })
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("#set heading") && t.includes("Call #nope(1) here")))
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Error: ") && t.includes("nope")), { timeout: 10_000 })
  // The message sits under its paragraph, and once measured the next paragraph moves below it.
  const below = () => {
    const message = app.layout("id:block-problem")
    const after = app.layout("id:editor >> text:After")
    return message !== null && after !== null && message.x > after.x && after.y >= message.y + message.height
  }
  await app.waitUntil(below)
})

test("a rendered call edits as raw Typst with its render above, live, and Escape puts it back", async () => {
  const app = await open("./fixture/LooksApp.tsx", DESKTOP)
  await app.waitFor("id:page-1")
  await app.press("id:editor >> text:More text.")
  await app.keyboard.press("mod+end")
  await app.type("id:editor", "\n")
  await app.paste("id:editor", { text: "#line(length: 40%)\n\nAfter" })
  await app.waitFor("id:block-render", { timeout: 10_000 })
  await app.press("label:Edit #line(length: 40%)")
  await app.waitFor("label:Typst source")
  // The render stays above the field while it is open.
  await app.waitFor("id:block-render-editing")
  await app.type("label:Typst source", "#v(1pt)\n")
  await app.waitUntil(() => app.texts().some((t) => t.includes("#v(1pt)\n#line(length: 40%)")))
  expect(app.shows("label:Typst source")).toBe(true)
  await app.keyboard.press("escape")
  await app.waitUntil(() => app.count("label:Typst source") === 0 && !app.texts().some((t) => t.includes("#v(1pt)")))
  await app.waitFor("id:block-render")
})

test("a labelled figure opened and closed with Escape shows its render again", async () => {
  const app = await open("./fixture/LooksApp.tsx", DESKTOP)
  await app.waitFor("id:page-1")
  await app.press("id:editor >> text:More text.")
  await app.keyboard.press("mod+end")
  await app.type("id:editor", "\n")
  await app.paste("id:editor", {
    text: [
      "#figure(",
      "  table(",
      "    columns: (1fr, 2fr),",
      "    table.header([*Category*], [*Description*]),",
      "    [Organisational], [Lack of skills],",
      "  ),",
      "  caption: [Barriers],",
      ") <tab-barriers>",
      "",
      "As shown in @tab-barriers, done.",
    ].join("\n"),
  })
  await app.waitFor("id:block-render", { timeout: 10_000 })
  await app.press("id:block-render")
  await app.waitFor("label:Typst source")
  await app.keyboard.press("escape")
  await app.waitUntil(() => app.count("label:Typst source") === 0)
  await app.waitFor("id:block-render", { timeout: 10_000 })
})
