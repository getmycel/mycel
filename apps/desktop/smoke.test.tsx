// Main's smoke test (`apps/web/e2e/smoke.ts`, the web app in Chromium) ported to
// the NSH app in a real Linux window, step by step: each test names the smoke
// step (its `console.log` line) it stands for.
//
//   ../../scripts/build-lock.sh nsh-vue test --target linux smoke.test.tsx
//
// Real windows only: headless (`nsh-vue test`) every test here reports skipped
// (`src/smoke/realWindow.ts`), so the headless suite is unchanged. Each test
// opens the app on a fresh data folder of its own (`nsh test --target` gives
// every app one under the system's temp folder), so the user's pages are
// never touched, and on the live network, as the smoke test is (Typst
// Universe packages, the GitHub card's request).
//
// A fresh NSH workspace has no pages (PARITY A "First run", [~]): the window
// opens on the welcome document, which is not a page. Where main's smoke works
// on its welcome or IEEE sample page, these tests make that page first, as a
// user would: New page, then the sample's Typst pasted into the Typst view.
//
// Skipped (each is a `test.skip` below, under the step's name), and why:
// - Function block editing (`/function`): deferred, PARITY B [ ] "Function
//   block with a body", waiting on nsh content node views.
// - Whole document: not built, PARITY C [ ] "Whole document toggle".
// - Keyboard toolbar navigation: on Linux NSH moves no keyboard focus between
//   a toolbar's buttons (PARITY E [~]); covered on macOS and the web headless.
// - PDF export, HTML export, Export .typ (zip), .mycel export and import, the
//   round trip, Import a folder, My templates (zip upload), Fonts (add a
//   .ttf), and the Image item's upload: each opens the system's file chooser
//   or save dialog, which a real window shows on the desktop and no test can
//   answer (`onPick` is headless only). Their pipelines are tested headless
//   (`dialogs/exports.test.tsx`, `workspace/importFiles.test.ts`,
//   `library/*.test.tsx`, `editor/images/*.test.ts`).
// - Packages are cached, local pages work, page files survive a reload, the
//   layout survives a reload: a reload is a second launch, and each `open`
//   under `--target` gets a fresh data folder, so nothing carries over. The
//   read-back is tested headless with stored state (`shell/shell.test.tsx`,
//   `pane/rail.test.ts`) and in Rust (`settle.rs`, `workspace.rs`).
// - Zotero: main answers api.zotero.org inside the page; a real window has no
//   stand-in network (`modules` and stubs are headless only) and no key.
// - Phones get the mobile layout: out of the port's scope (desktop only).
// - Images by drop or the Image item, page files in the rail (used, removing
//   unused), files dropped on the sidebar, front matter, source files (.bib),
//   Ctrl+Alt+R for Add a source, backlinks and page links, the template
//   gallery, dragging: not ported yet (the lanes ran out of time); each is a
//   `test.skip` at the end of this file. Their behaviour is tested headless
//   (`workspace/*.test.tsx`, `pane/*.test.tsx`, `editor/**/*.test.tsx`).
import { expect, open, test, type App } from "nsh/test"
import { PIN_HOLD } from "./src/pane/rail"
import { realWindow } from "./src/smoke/realWindow"

const REAL = await realWindow("./src/smoke/Probe.tsx")
/** A step that runs in a real window and reports skipped headless. */
const declare = REAL ? test : test.skip
/** The longest a step may take: a live compile with Universe packages is slow. */
const LONG = 120_000
/** Where a failed step leaves a picture of its window (`.nsh/` is ignored by Git). */
const FAILURES = ".nsh/test"

/** The app the running step opened last, for its picture when it fails. */
let current: App | null = null

/** A smoke step: a test in a real window that leaves a screenshot when it fails. */
function step(name: string, body: () => Promise<void>, timeout = LONG): void {
  declare(name, async () => {
    current = null
    try {
      await body()
    } catch (error) {
      const slug = name.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)
      // `launch` sets `current` meanwhile, which the narrowing after `current = null` misses.
      await (current as App | null)?.screenshot(`${FAILURES}/smoke-failed-${slug}.png`).catch(() => undefined)
      throw error
    }
  }, timeout)
}

// 1080 points wide: KWin puts the test window on any of the desktop's screens, and the
// narrowest here is 1080 wide (a wider window is cut to it, and the layout would
// change from run to run).
const DESKTOP = { platform: "linux", width: 1080, height: 800, network: "live" } as const

/** The app in a window, once the welcome document compiled. */
async function launch(options: { width?: number; height?: number } = {}): Promise<App> {
  const app = await open("./App.tsx", { ...DESKTOP, ...options })
  current = app
  await app.waitFor("id:page-1", { timeout: 60_000 })
  return app
}

/** Waits until `ok()` holds; a failure names `what` (a bare waitUntil says only that it timed out). */
async function until(app: App, what: string, ok: () => boolean, timeout = 5_000): Promise<void> {
  try {
    await app.waitUntil(ok, { timeout })
  } catch (error) {
    throw new Error(`${what}: never happened (${(error as Error).message.split(";")[0]})`)
  }
}

/**
 * Types `text` (starting `/`, `#`, `@` or `[[`) into the editor so its menu
 * opens: the trigger as a key, the rest typed. On real Linux `type` hands the
 * editor its text in one go, as a paste would, and a menu opens only on its
 * trigger typed alone (`keyboard.press` types only keys without Shift).
 */
async function menu(app: App, text: string): Promise<void> {
  const trigger = text.startsWith("[[") ? "[[" : text.slice(0, 1)
  if (trigger === "/") await app.keyboard.press("/")
  else if (trigger === "#") await app.keyboard.press("shift+3")
  else if (trigger === "@") await app.keyboard.press("shift+2")
  else if (trigger === "[[") {
    await app.keyboard.press("[")
    await app.keyboard.press("[")
  } else throw new Error(`no menu opens on ${JSON.stringify(text)}`)
  await app.waitFor("id:slash-menu")
  const rest = text.slice(trigger.length)
  if (rest) await app.type("id:editor", rest)
}

/** The focused pane's document as Typst: the Typst view's text, then back to blocks. */
async function source(app: App): Promise<string> {
  await app.press("id:source-switch:a:typst")
  await app.waitFor("id:source-editor")
  const text = app.value("id:source-editor") ?? ""
  await app.press("id:source-switch:a:blocks")
  await app.waitUntil(() => !app.shows("id:source-editor"))
  return text
}

/** Waits until the focused pane's Typst has what `ok` wants. */
async function sourceUntil(app: App, ok: (text: string) => boolean, timeout = 10_000): Promise<string> {
  const end = Date.now() + timeout
  for (;;) {
    const text = await source(app)
    if (ok(text)) return text
    if (Date.now() > end) throw new Error(`the source never matched:\n${text}`)
    await app.wait(300)
  }
}

/**
 * A new page whose Typst is `text`, made as a user would: New page, the Typst
 * view, the text pasted there, back to blocks. Resolves once its row is
 * named after its first heading, `title`.
 */
async function pageWith(app: App, text: string, title: string): Promise<void> {
  await app.press("id:new-page")
  await app.waitFor("id:page:Untitled")
  await app.waitUntil(() => app.enabled("id:source-switch:a:typst"))
  await app.press("id:source-switch:a:typst")
  await app.waitFor("id:source-editor")
  await app.clear("id:source-editor")
  await app.paste("id:source-editor", { text })
  await app.press("id:source-switch:a:blocks")
  await app.waitUntil(() => !app.shows("id:source-editor"))
  await app.waitFor(`id:page:${title}`, { timeout: 10_000 })
}

/** The accessibility labels on screen, in order. */
function labels(app: App): string[] {
  const out: string[] = []
  const walk = (node: ReturnType<App["accessibility"]>) => {
    if (!node) return
    if (node.label) out.push(node.label)
    for (const child of node.children ?? []) walk(child)
  }
  walk(app.accessibility())
  return out
}

/** The heading the rail's Contents tab marks as the reader's place. */
function marked(app: App): string | undefined {
  const find = (node: ReturnType<App["accessibility"]>): string | undefined => {
    if (!node) return undefined
    if (node.selected) return node.label ?? undefined
    for (const child of node.children ?? []) {
      const found = find(child)
      if (found) return found
    }
    return undefined
  }
  return find(app.accessibility("id:contents-list"))
}

/** The welcome document's Typst, read from the window it opens with. */
async function welcomeSource(app: App): Promise<string> {
  await app.waitUntil(() => app.enabled("id:source-switch:a:typst"))
  return source(app)
}

/** The welcome sample as a page, open. */
async function welcomePage(app: App): Promise<void> {
  const text = await welcomeSource(app)
  expect(text.startsWith("= Welcome to Mycel")).toBe(true)
  await pageWith(app, text, "Welcome to Mycel")
}

/**
 * The sidebar hidden, so the editor is wide enough for the welcome heading on
 * one line: beside the sidebar it wraps after "Welcome to", and End stops there.
 */
async function wideEditor(app: App): Promise<void> {
  await app.keyboard.press("mod+alt+b")
  await app.waitUntil(() => !app.shows("id:sidebar"))
}

// ---------------------------------------------------------------------------
// The welcome page
// ---------------------------------------------------------------------------

step("menus work (page menu: 5 commands in 3 groups; Mycel ▾ has the Library; star toggles by the title)", async () => {
  const app = await launch()
  await welcomePage(app)
  await app.press("id:page-actions")
  for (const item of ["Template options…", "Files…", "Export…", "Export to folder…", "Delete page…"]) await app.waitFor(item)
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("Delete page…"))
  await app.press("id:mycel-menu")
  await app.waitFor("Library…")
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("Library…"))
  await app.press("id:star")
  await app.waitUntil(() => app.accessibility("id:star")?.label === "Remove from starred")
  await app.waitFor("id:starred:Welcome to Mycel")
  await app.press("id:star")
  await app.waitUntil(() => app.accessibility("id:star")?.label === "Add to starred")
})

step("welcome page works (default template, options, A5 applied)", async () => {
  const app = await launch()
  await welcomePage(app)
  expect((await source(app)).includes("#show:")).toBe(false)
  await app.press("id:page-actions")
  await app.press("Template options…")
  await app.waitFor("id:option-input:paper")
  for (const name of ["paper", "text-size", "font", "justify"]) expect(app.shows(`id:option-input:${name}`)).toBe(true)
  await app.type("id:option-input:paper", "\"a5\"")
  await app.press("id:options-save")
  await app.waitUntil(() => !app.shows("id:options-save"))
  // The options are the page's template attribute, not its Typst. The A5
  // page (main checks its 419.5pt width) has the A4 page's shape, so look
  // for what it does to the welcome text: it no longer fits on one page.
  await app.waitFor("id:page-2", { timeout: 15_000 })
  await app.press("id:page-actions")
  await app.press("Template options…")
  await app.waitFor("id:option-input:paper")
  expect(app.value("id:option-input:paper")).toBe("\"a5\"")
})

step("document rail works (contents tab beside the editor, click moves the caret, follows scrolling, zoom in the strip, fold remembered)", async () => {
  const app = await launch()
  await welcomePage(app)
  // Main widens its window to 1400 for this step; here the sidebar makes way,
  // so the editor side is wide enough for the rail to start open (520).
  await app.keyboard.press("mod+alt+b")
  await app.waitUntil(() => !app.shows("id:sidebar"))
  await app.waitFor("id:contents-list")
  for (const heading of ["Welcome to Mycel", "Writing", "Tasks", "A live plugin"]) expect(app.shows(`id:contents-list >> text:${heading}`)).toBe(true)
  await until(app, "the first heading marked", () => marked(app) === "Welcome to Mycel")
  // Clicking an entry scrolls to the heading, puts the caret there and marks it.
  await app.press("id:contents-list >> text:Tasks")
  await until(app, `Tasks marked after its press (marked: ${marked(app)})`, () => marked(app) === "Tasks")
  // Scrolling by hand moves the mark: the end is the last heading, the top the first.
  // Not at once: a scroll within PIN_HOLD (900 ms) of the press counts as the
  // jump's own and leaves the chosen heading marked (main unpins on the
  // reader's wheel or key at once; DESIGN.md, screenshot review).
  await app.wait(PIN_HOLD + 100)
  await app.scroll("id:editor", 5000)
  await until(app, `the last heading marked at the end (marked: ${marked(app)})`, () => marked(app) === "A live plugin")
  await app.scroll("id:editor", -5000)
  await until(app, `the first heading marked at the top (marked: ${marked(app)})`, () => marked(app) === "Welcome to Mycel")
  // The editor's zoom is in the strip above it, and doesn't scale the rail.
  const railWidth = app.layout("id:rail")?.width
  await app.press("id:editor-zoom-in")
  await app.press("id:editor-zoom-in")
  await until(app, "editor zoom two steps in (125%)", () => app.shows("id:editor-zoom:a >> text:125%"))
  expect(app.layout("id:rail")?.width).toBe(railWidth)
  await app.press("id:editor-zoom-level")
  await until(app, "editor zoom back at 100%", () => app.shows("id:editor-zoom:a >> text:100%"))
  // Folding the rail is remembered; the folded strip opens it at a tab.
  await app.press("id:rail-fold")
  await app.waitFor("id:rail-open:contents")
  expect(app.shows("id:contents-list")).toBe(false)
  await app.press("id:rail-open:contents")
  await app.waitFor("id:contents-list")
})

// ---------------------------------------------------------------------------
// Rendered blocks
// ---------------------------------------------------------------------------

step("block renders work (live plugin, display math; click opens the source)", async () => {
  const app = await launch()
  await welcomePage(app)
  // The live plugin's card (a network request) and the display math draw their crop.
  await until(app, "two rendered blocks", () => app.count("id:block-render") >= 2, 30_000)
  const card = app.layout("label:Edit #repo-card(\"typst/typst\")")
  expect(card !== null && card.height >= 20).toBe(true)
  // Clicking a rendered block opens its source; Escape closes it without touching the document.
  const before = await source(app)
  await app.press("label:Edit $ sum_(i=1)^n i = (n (n + 1)) / 2 $")
  await app.waitFor("label:Math source")
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("label:Math source"))
  expect(await source(app)).toBe(before)
})

step("edit mode renders an edited block on its own, before the deferred full compile", async () => {
  const app = await launch()
  await welcomePage(app)
  await until(app, "the math block's crop", () => app.count("id:block-render") >= 2, 30_000)
  await app.press("id:view-mode:edit")
  await app.waitUntil(() => !app.shows("id:pane:a:preview"))
  await app.wait(2000)
  await app.press("label:Edit $ sum_(i=1)^n i = (n (n + 1)) / 2 $")
  await app.waitFor("label:Math source")
  await app.clear("label:Math source")
  await app.type("label:Math source", "x^2 + y^2 = z^2")
  // The open field shows the block's own render above it, made from the edited source.
  await until(app, "the edited math's render above its field", () => app.shows("id:block-render-editing"), 10_000)
  await app.keyboard.press("mod+enter")
  await app.waitUntil(() => !app.shows("label:Math source"))
  await until(app, `the edited math in the document (${labels(app).filter((l) => l.startsWith("Edit")).join(" | ")})`, () => labels(app).some((l) => l.startsWith("Edit") && l.includes("x^2 + y^2 = z^2")))
  await app.press("id:view-mode:split")
})

step("crops swap without flicker while typing elsewhere", async () => {
  const app = await launch()
  await welcomePage(app)
  await wideEditor(app)
  await until(app, "the crops", () => app.count("id:block-render") >= 2, 30_000)
  const crops = app.count("id:block-render")
  await app.press("id:editor >> text:Welcome to Mycel")
  await app.keyboard.press("end")
  let fewest = crops
  for (const key of [" ", "a", "g", "a", "i", "n"]) {
    await app.keyboard.press(key === " " ? "space" : key)
    fewest = Math.min(fewest, app.count("id:block-render"))
    await app.wait(60)
    fewest = Math.min(fewest, app.count("id:block-render"))
  }
  await sourceUntil(app, (text) => text.includes("Welcome to Mycel again"))
  for (let i = 0; i < 1500 / 50; i++) {
    fewest = Math.min(fewest, app.count("id:block-render"))
    await app.wait(50)
  }
  expect(fewest).toBe(crops)
})

step("rendered calls edit as source (render above, live updates, Escape restores)", async () => {
  const app = await launch()
  await welcomePage(app)
  await until(app, "the card's crop", () => app.count("id:block-render") >= 2, 30_000)
  await app.press("label:Edit #repo-card(\"typst/typst\")")
  await app.waitFor("label:Typst source")
  expect(app.value("label:Typst source")).toBe("#repo-card(\"typst/typst\")")
  // As main does: the caret to the end of the field first (it opens at the start).
  await app.keyboard.press("mod+end")
  await until(app, "the call's render above its field", () => app.shows("id:block-render-editing"), 15_000)
  // Edits go live: the page compiles while the field stays open. (Main reads
  // its source panel here; the NSH app shows the Typst only in the Typst
  // view, and switching to it would close the field, so the live document
  // isn't read here; `editor.test.tsx` checks it headless.)
  await app.type("label:Typst source", "\n#v(1pt)")
  await app.wait(1000)
  expect(app.shows("label:Typst source")).toBe(true)
  // The live update leaves the caret where it was: typing goes on at the end.
  await app.type("label:Typst source", "2")
  await until(app, `typing after the live update at the end (${JSON.stringify(app.value("label:Typst source"))})`, () => (app.value("label:Typst source") ?? "").endsWith("#v(1pt)2"))
  // A long source scrolls inside its field (about twenty lines).
  for (let i = 0; i < 30; i++) await app.type("label:Typst source", `\n// line ${i}`)
  const field = app.layout("label:Typst source")
  expect(field !== null && field.height < 600).toBe(true)
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("label:Typst source"))
  const restored = await source(app)
  expect(restored).toContain("#repo-card(\"typst/typst\")")
  expect(restored).not.toContain("#v(1pt)")
})

step("plugins work (built-in card listed, # command inserts it, unknown host blocked and allowed on request)", async () => {
  const app = await launch()
  await welcomePage(app)
  await app.press("id:mycel-menu")
  await app.press("Library…")
  await app.waitFor("id:library-tabs")
  await app.press("Plugins")
  await app.waitFor("id:plugin:@mycel/github-card:0.2.0")
  await until(app, "the card's host listed", () => app.texts().some((t) => t.includes("api.github.com")))
  await app.press("id:library-close")
  await app.waitUntil(() => !app.shows("id:library"))
  // The # menu's plugin command inserts the import and the call.
  await wideEditor(app)
  await app.press("id:editor >> text:Welcome to Mycel")
  await app.keyboard.press("end")
  await app.keyboard.press("enter")
  await menu(app, "/github")
  await app.waitFor("id:slash-menu")
  await app.waitFor("text:GitHub repo card")
  await app.keyboard.press("enter")
  await sourceUntil(app, (text) => text.split('#import "@mycel/github-card:0.2.0": repo-card').length > 2)
  // A fetch to a host no plugin was granted is blocked, and the app asks.
  await app.press("id:editor >> text:Welcome to Mycel")
  await app.keyboard.press("end")
  await app.keyboard.press("enter")
  await app.paste("id:editor", { text: '#import "@mycel/sdk:0.1.0": request\n\n#request("https://blocked.example/data").status' })
  await app.waitFor("id:blocked-host", { timeout: 20_000 })
  await until(app, "the prompt names the host", () => app.texts().some((t) => t.includes("blocked.example")))
  await app.press("id:blocked-host-allow")
  await app.waitUntil(() => !app.shows("id:blocked-host"))
  // The sidebar back, for its Mycel menu.
  await app.keyboard.press("mod+alt+b")
  await app.waitFor("id:sidebar")
  await app.press("id:mycel-menu")
  await app.press("Library…")
  await app.press("Plugins")
  await app.waitFor("id:host:blocked.example")
  await app.press("id:forget-host:blocked.example")
  await app.waitUntil(() => !app.shows("id:host:blocked.example"))
  await app.press("id:library-close")
})

// ---------------------------------------------------------------------------
// The IEEE sample: a Universe template, the preview and the strips
// ---------------------------------------------------------------------------

/** Main's second sample page (`apps/web/src/sample-ieee.typ`). */
const IEEE = `#import "@preview/charged-ieee:0.1.4": ieee
#show: ieee.with(
  title: [Mycel: a Typst-native workspace],
  authors: ((name: "Mycel", organization: [getmycel]),),
  abstract: [Edit this document as blocks on the left. It is serialized to Typst and compiled by the WebAssembly engine in a worker on every change.],
)

= Introduction <intro>
Mycel keeps documents as *blocks* and renders them with _Typst_. Inline math like $a^2 + b^2 = c^2$ works, and so does display math:

$ sum_(i=1)^n i = (n (n + 1)) / 2 $

== Tasks
- [x] Typst engine in WebAssembly
- [x] Blocks ↔ Typst round trip
- [ ] Mobile build

== A live plugin
#import "@mycel/github-card:0.2.0": repo-card
#repo-card("typst/typst")
`
/** The IEEE page's title: its template's `title`. */
const IEEE_TITLE = "Mycel: a Typst-native workspace"

/** The IEEE sample as a page, open, once its Universe template compiled. */
async function ieeePage(app: App): Promise<void> {
  await pageWith(app, IEEE, IEEE_TITLE)
  await until(app, "the IEEE page compiled with its Universe template", () => app.texts().some((t) => t.startsWith("Compiled in")) && app.shows("id:page-1"), 90_000)
}

step("status: the IEEE sample compiles with its Universe template; the contents tab keeps Typst's heading numbers", async () => {
  const app = await launch()
  await ieeePage(app)
  // Main's font-store step: charged-ieee names TeX Gyre Termes, which the font store has.
  // Nothing on screen names the face; a missing font would be offered under the preview.
  expect(app.shows("id:missing-fonts")).toBe(false)
  // The contents tab keeps the numbers Typst prints (the IEEE template numbers its headings).
  await app.press("id:view-mode:edit")
  await app.waitFor("id:contents-list")
  await until(app, `numbered entries (${labels(app).join(" | ")})`, () => labels(app).some((l) => /^I\.? Introduction/.test(l)), 15_000)
})

step("click-to-block works", async () => {
  const app = await launch()
  await ieeePage(app)
  const before = await source(app)
  const page = app.layout("id:page-1")
  expect(page).not.toBe(null)
  // A press must land on a glyph (blank paper moves nothing). At Fit in a 1080-wide window
  // the page is small, so try points on the lines of the first paragraph and of the task list
  // (the title comes from the template package, no block) until one lands: the caret goes
  // there, so a typed letter shows in the source.
  const points = [0.265, 0.287, 0.378, 0.395].flatMap((y) => [0.15, 0.2, 0.25, 0.3].map((x) => ({ x, y })))
  let hit = false
  for (const { x, y } of points) {
    await app.press("id:page-1", { position: { x: (page?.width ?? 0) * x, y: (page?.height ?? 0) * y } })
    await app.wait(300)
    await app.keyboard.press("q")
    await app.wait(300)
    hit = (await source(app)) !== before
    if (hit) break
  }
  expect(hit).toBe(true)
})

step("caret in the preview works (Ctrl+Alt+P marks it)", async () => {
  const app = await launch()
  await ieeePage(app)
  await app.press("id:editor >> text:Typst engine in WebAssembly")
  await app.keyboard.press("mod+alt+p")
  await app.waitFor("id:caret-marker")
})

step("preview zoom works (Fit → a level and back with the level's press)", async () => {
  const app = await launch()
  await ieeePage(app)
  await app.waitFor("id:zoom-bar >> text:Fit")
  const width = () => app.layout("id:page-1")?.width ?? 0
  const fit = width()
  await app.press("id:zoom-in")
  await app.press("id:zoom-in")
  await until(app, "a zoom level", () => !app.shows("id:zoom-bar >> text:Fit"))
  await until(app, "a wider page", () => width() > fit)
  // Main resets with Ctrl+0. The preview hears its keys in a focusable view's
  // onKeyDown, which `keyboard.press` does not reach (it goes to a shortcut, a
  // menu item or a focused input; nsh/test's Keyboard.press): tried on Linux,
  // a press on blank paper then Ctrl+0 left 67%. The zoom level's press is the
  // same reset.
  await app.press("id:zoom-level")
  await until(app, "Fit again", () => app.shows("id:zoom-bar >> text:Fit") && Math.abs(width() - fit) <= 1)
})

step("editor zoom works (steps, text grows, Ctrl+0 resets)", async () => {
  const app = await launch()
  await ieeePage(app)
  // The editor strip shows the zoom only beside an editor side of 520 or more:
  // at 1080 the sidebar makes way, as in the rail step.
  await app.keyboard.press("mod+alt+b")
  await app.waitUntil(() => !app.shows("id:sidebar"))
  await app.waitFor("id:editor-zoom:a >> text:100%")
  const size = () => app.spanStyle("id:editor >> text:Typst engine in WebAssembly").fontSize
  const plain = size()
  await app.press("id:editor-zoom-in")
  await app.press("id:editor-zoom-in")
  await until(app, "125%", () => app.shows("id:editor-zoom:a >> text:125%"))
  await until(app, `larger text (${size()} at 100% ${plain})`, () => size() > plain * 1.2)
  // A click lands the caret in the text, and Ctrl+0 there puts 100% back.
  await app.press("id:editor >> text:Typst engine in WebAssembly")
  await app.keyboard.press("mod+0")
  await until(app, "100% again", () => app.shows("id:editor-zoom:a >> text:100%") && size() === plain)
})

step("strips work (rendered-block cue, Blocks | Typst switch, Follow on)", async () => {
  const app = await launch()
  await ieeePage(app)
  // The rendered-block cue: a rule in the margin before each rendered block, its hover tag "Typst · click to edit".
  await until(app, "rendered blocks", () => app.count("id:block-render") > 0, 30_000)
  expect(app.texts().filter((t) => t === "Typst · click to edit").length).toBeGreaterThan(0)
  // A segment reports itself selected, or pressed as the string "true" (the trail learning).
  const on = (selector: string) => {
    const node = app.accessibility(selector)
    return node?.selected === true || String(node?.pressed) === "true"
  }
  expect(on("id:source-switch:a:blocks")).toBe(true)
  expect(on("id:source-switch:a:typst")).toBe(false)
  await app.press("id:source-switch:a:typst")
  await app.waitFor("id:source-editor")
  await app.press("id:source-switch:a:blocks")
  await app.waitUntil(() => !app.shows("id:source-editor") && app.shows("id:editor"))
  expect(app.accessibility("id:follow-toggle")?.selected).toBe(true)
})

step("command palette works (Ctrl+P runs view commands, finds pages, Escape closes)", async () => {
  const app = await launch()
  await ieeePage(app)
  const SEARCH = "label:Find a command or page"
  const run = async (query: string, option: string) => {
    await app.keyboard.press("mod+p")
    await app.waitFor("id:palette-list")
    await app.type(SEARCH, query)
    // Enter runs the first entry: wait until the filter has narrowed the list to it.
    await app.waitUntil(() => app.shows(`id:palette-list >> text:${option}`) && !app.shows("id:palette-list >> text:Library…"))
    await app.keyboard.press("enter")
    await app.waitUntil(() => !app.shows("id:palette-list"))
  }
  await run("preview only", "Preview only")
  await until(app, "preview only", () => !app.shows("id:pane:a:editor") && app.shows("id:pane:a:preview"))
  await run("editor and preview", "Editor and preview")
  await until(app, "both sides", () => app.shows("id:pane:a:editor") && app.shows("id:pane:a:preview"))
  await app.keyboard.press("mod+p")
  await app.waitFor("id:palette-list")
  await app.type(SEARCH, "Mycel: a Typst")
  await app.waitFor(`id:palette-list >> text:${IEEE_TITLE}`)
  // Escape clears the query first, then closes (CommandPalette.vue; main's closes at once).
  await app.keyboard.press("escape")
  await app.waitUntil(() => app.value(SEARCH) === "" && app.shows("id:palette-list"))
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("id:palette-list"))
})

step("template options work (fields of the template, text title and code paper size saved)", async () => {
  const app = await launch()
  await ieeePage(app)
  await app.press("id:page-actions")
  await app.press("Template options…")
  await app.waitFor("id:option-input:title", { timeout: 15_000 })
  for (const name of ["title", "authors", "abstract", "paper-size"]) expect(app.shows(`id:option-input:${name}`)).toBe(true)
  // Content options are text without brackets; code options stay code.
  expect(app.value("id:option-input:title")).toBe("Mycel: a Typst-native workspace")
  await app.clear("id:option-input:title")
  await app.type("id:option-input:title", "Retitled")
  await app.type("id:option-input:paper-size", "\"a5\"")
  await app.press("id:options-save")
  await app.waitUntil(() => !app.shows("id:options-save"))
  const text = await sourceUntil(app, (t) => t.includes("title: [Retitled]"))
  expect(text).toContain("paper-size: \"a5\"")
})

step("after edit: typing in the first paragraph recompiles", async () => {
  const app = await launch()
  await ieeePage(app)
  await app.press("id:editor >> text:Typst engine in WebAssembly")
  await app.keyboard.press("end")
  await app.type("id:editor", " Edited live!")
  await sourceUntil(app, (t) => t.includes("Edited live!"))
  await until(app, "compiled", () => app.texts().some((t) => t.startsWith("Compiled in")), 15_000)
})

// ---------------------------------------------------------------------------
// Editing (main types these into its welcome page; here a short page of their own)
// ---------------------------------------------------------------------------

/** A page of a heading and a line, open, the caret at its end. */
async function notesPage(app: App): Promise<void> {
  await pageWith(app, "= Notes\n\nHello\n", "Notes")
  await atEnd(app)
}

/** The caret at the end of the notes page (after a source read it is not where it was). */
async function atEnd(app: App): Promise<void> {
  await app.press("id:editor >> text:Hello")
  await app.keyboard.press("mod+end")
}

step("Typst typing shortcuts work (== heading, *bold*, _emph_, + list)", async () => {
  const app = await launch()
  await notesPage(app)
  // Each rule runs as its closing key goes in: typed in pieces, as a person types.
  for (const piece of ["\n== Moi", "\nSome *bold*", " and _emph_", " text.", "\n+ first item"]) await app.type("id:editor", piece)
  const text = await sourceUntil(app, (t) => t.includes("+ first item"))
  for (const expected of ["\n== Moi\n", "\nSome *bold* and _emph_ text.\n", "\n+ first item"]) expect(text).toContain(expected)
  expect(text).not.toContain("\\=")
  expect(text).not.toContain("\\*")
})

step("math editing works (inline $..$ rule, click to edit, Ctrl+Enter)", async () => {
  const app = await launch()
  await notesPage(app)
  for (const piece of ["\nArea $x^2$", " done"]) await app.type("id:editor", piece)
  await app.waitFor("label:Edit $x^2$")
  await app.press("label:Edit $x^2$")
  await app.waitFor("label:Math source")
  await app.clear("label:Math source")
  await app.type("label:Math source", "pi r^2")
  await app.keyboard.press("enter")
  await until(app, "the inline field closed", () => app.count("label:Math source") === 0)
  // Display math: `$$ ` makes it with its source open at once; Ctrl+Enter commits.
  await atEnd(app)
  await app.type("id:editor", "\n$$")
  await app.type("id:editor", " ")
  await app.waitFor("label:Math source")
  await app.type("label:Math source", "x^2")
  await app.keyboard.press("mod+enter")
  await until(app, "the display field closed", () => app.count("label:Math source") === 0)
  await app.press("label:Edit $ x^2 $")
  await app.waitFor("label:Math source")
  await app.keyboard.press("mod+end")
  await app.type("label:Math source", " + 1")
  await app.keyboard.press("mod+enter")
  await until(app, "the display field closed again", () => app.count("label:Math source") === 0)
  const text = await sourceUntil(app, (t) => t.includes("x^2 + 1 $"))
  expect(text).toContain("Area $pi r^2$ done")
})

step("formatting bubble and links work (bold, Ctrl+K, link bubble, Alt+F10)", async () => {
  const app = await launch()
  await notesPage(app)
  await app.type("id:editor", "\nLink me")
  await app.keyboard.press("shift+home")
  await app.waitFor("id:format-bubble")
  await app.press("id:format:bold")
  await app.keyboard.press("mod+k")
  await app.waitFor("id:link:address")
  await app.type("id:link:address", "typst.app")
  await app.press("id:link:save")
  // Into the link (Save leaves the caret after it, outside): its bubble opens, edits or removes it.
  await app.keyboard.press("arrowleft")
  await app.keyboard.press("arrowleft")
  await app.waitFor("id:link:remove")
  expect(app.texts().some((t) => t.includes("typst.app"))).toBe(true)
  // Alt+F10 puts the keys on the bubble: End is Remove, Enter presses it.
  await app.keyboard.press("alt+f10")
  await app.keyboard.press("end")
  await app.keyboard.press("enter")
  await until(app, "the link bubble gone", () => !app.shows("id:link:remove"))
  const text = await source(app)
  expect(text).toContain("*Link me*")
  expect(text).not.toContain("#link(")
})

step("pasted Typst and block diagnostics work (undo clears it)", async () => {
  const app = await launch()
  await notesPage(app)
  await app.keyboard.press("enter")
  await app.paste("id:editor", { text: "=== Pasted\n\nCall #nope(1) here" })
  await app.waitFor("id:editor >> text:Pasted")
  // The compile's error shows under the block it is in.
  await until(app, "the block's problem", () => app.texts().some((t) => t.includes("nope")) && app.shows("id:block-problem"), 30_000)
  for (let i = 0; i < 4 && app.shows("id:block-problem"); i++) {
    await app.keyboard.press("mod+z")
    await app.wait(400)
  }
  await until(app, "no problem left", () => !app.shows("id:block-problem"), 10_000)
  expect(app.shows("id:editor >> text:Pasted")).toBe(false)
})

step("shortcut help works (Ctrl+/ opens, Esc closes)", async () => {
  const app = await launch()
  await app.keyboard.press("mod+/")
  await app.waitFor("id:shortcuts")
  await app.keyboard.press("escape")
  await until(app, "the help closed", () => !app.shows("id:shortcuts"))
})

step("settings work (Mocha applies, Ctrl+, opens, back to Match system)", async () => {
  const app = await launch()
  await app.press("id:mycel-menu")
  await app.press("Settings…")
  await app.waitFor("id:settings")
  await app.press("id:theme-Catppuccin:catppuccin-mocha")
  await until(app, "Mocha's canvas", () => app.viewStyle("id:shell")?.backgroundColor === "#1e1e2eff")
  await app.keyboard.press("escape")
  await until(app, "settings closed", () => !app.shows("id:settings"))
  // The Typst view takes the theme's syntax colours: a heading is not the plain text colour.
  await app.press("id:source-switch:a:typst")
  await app.waitFor("id:source-editor")
  await app.press("id:source-switch:a:blocks")
  await app.waitUntil(() => !app.shows("id:source-editor"))
  await app.keyboard.press("mod+,")
  await app.waitFor("id:settings")
  await app.press("id:theme-system:system")
  await until(app, "Mycel's own canvas", () => app.viewStyle("id:shell")?.backgroundColor !== "#1e1e2eff")
  await app.keyboard.press("escape")
  await until(app, "settings closed again", () => !app.shows("id:settings"))
})

step("slash menu works (filter, arrows, Enter, heading + math)", async () => {
  const app = await launch()
  await notesPage(app)
  await app.keyboard.press("enter")
  await menu(app, "/head")
  expect(app.shows("id:option:h3")).toBe(true)
  expect(app.shows("id:option:bullet")).toBe(false)
  await app.keyboard.press("arrowdown")
  await app.keyboard.press("enter")
  await until(app, "the menu closed", () => !app.shows("id:slash-menu"))
  await app.type("id:editor", "Slash heading")
  await app.keyboard.press("enter")
  await menu(app, "/math")
  await app.keyboard.press("enter")
  // The new empty block opens its field at once (main's source-view.ts, "starts in edit mode").
  await app.waitFor("label:Math source")
  await app.type("label:Math source", "e^(i pi) = -1")
  await app.keyboard.press("mod+enter")
  await until(app, "the field closed", () => app.count("label:Math source") === 0)
  const text = await sourceUntil(app, (t) => t.includes("e^(i pi)"))
  expect(text).toContain("\n== Slash heading\n")
  expect(text).toContain("$ e^(i pi) = -1 $")
  expect(app.shows("id:slash-menu")).toBe(false)
})

step("block sources edit in place, and Backspace removes an empty block", async () => {
  const app = await launch()
  await notesPage(app)
  await app.type("id:editor", "\n$$")
  await app.type("id:editor", " ")
  await app.waitFor("label:Math source")
  await app.type("label:Math source", "x^2")
  await app.keyboard.press("mod+enter")
  // Pressed once its render is drawn: a press as the chip gives way to the render can land on
  // the view that goes (it was lost in one of two runs).
  await until(app, "the block's render", () => app.count("label:Math source") === 0 && app.count("id:block-render") > 0, 15_000)
  // Its source opens in its place: the chip it shows by is gone while the field is open.
  await app.press("label:Edit $ x^2 $")
  await app.waitFor("label:Math source")
  expect(app.shows("label:Edit $ x^2 $")).toBe(false)
  await app.keyboard.press("escape")
  await until(app, "the field closed", () => app.count("label:Math source") === 0 && app.shows("label:Edit $ x^2 $"))
  // An empty block: Backspace in its field removes it.
  await atEnd(app)
  await app.keyboard.press("enter")
  await menu(app, "/math")
  await app.keyboard.press("enter")
  // The new empty block opens its field at once, its source in the block's place.
  await app.waitFor("label:Math source")
  expect(app.shows("id:editor >> text:$  $")).toBe(false)
  await app.keyboard.press("backspace")
  await until(app, "the empty block removed", () => app.count("label:Math source") === 0 && !app.shows("id:editor >> text:$  $"))
  const text = await source(app)
  expect(text.match(/\$/g)?.length).toBe(2)
})

step("tables work (slash insert, Tab between cells, markers stay text, Table… → Insert column right)", async () => {
  const app = await launch()
  await notesPage(app)
  await app.keyboard.press("enter")
  await menu(app, "/table")
  await app.keyboard.press("enter")
  await until(app, "the menu closed", () => !app.shows("id:slash-menu"))
  for (const [i, text] of ["Name", "Size", "Note", "a", "- b", "---"].entries()) {
    if (i) await app.keyboard.press("tab")
    await app.type("id:editor", text)
  }
  const text = await sourceUntil(app, (t) => t.includes("table.header("))
  expect(text).toContain("#table(\n  columns: 3,\n  table.header([Name], [Size], [Note]),\n  [a], [\\- b], [\\-\\--],\n  [], [], [],\n)")
  await app.rightClick("id:editor >> text:Size")
  await app.chooseMenuItem("Table… > Insert column right")
  await sourceUntil(app, (t) => t.includes("columns: 4,"))
})

step("# menu and typed calls work (undo restores the text)", async () => {
  const app = await launch()
  await notesPage(app)
  await app.keyboard.press("enter")
  await menu(app, "#head")
  await app.keyboard.press("enter")
  await until(app, "the menu closed", () => !app.shows("id:slash-menu"))
  await app.type("id:editor", "Hash heading")
  await app.keyboard.press("enter")
  await app.type("id:editor", "#line(length: 30%)")
  expect(app.shows("id:slash-menu")).toBe(false)
  await app.keyboard.press("enter")
  await app.waitFor("label:Edit #line(length: 30%)", { timeout: 10_000 })
  // One undo gives the text back; redo makes it a block again.
  await app.keyboard.press("mod+z")
  await until(app, "the call as text again", () => !app.shows("label:Edit #line(length: 30%)") && app.shows("id:editor >> text:#line(length: 30%)"))
  await app.keyboard.press("mod+shift+z")
  await app.waitFor("label:Edit #line(length: 30%)")
  const text = await source(app)
  expect(text).toContain("= Hash heading")
  expect(text).toContain("\n#line(length: 30%)")
  expect(text).not.toContain("\\#line")
})

// ---------------------------------------------------------------------------
// Pages: the list and the tree
// ---------------------------------------------------------------------------

/** Whether the tree marks `title`'s row as the page shown. */
const shownInTree = (app: App, title: string) => app.accessibility(`id:page:${title}`)?.selected === true

step("page list works (switch, rename, delete)", async () => {
  const app = await launch()
  await pageWith(app, "= First\n\nOne\n", "First")
  await pageWith(app, "= Second\n\nTwo\n", "Second")
  await until(app, "Second shown", () => shownInTree(app, "Second"))
  // A press on a row opens its page.
  await app.press("id:page:First")
  await until(app, "First shown", () => shownInTree(app, "First") && app.shows("id:editor >> text:One"))
  // Rename from the row's menu; a renamed title stops following the content.
  await app.press("id:page-actions:First")
  await app.press("Rename")
  await app.waitFor("id:rename")
  await app.clear("id:rename")
  await app.type("id:rename", "Renamed page")
  await app.submit("id:rename")
  await app.waitFor("id:page:Renamed page")
  expect(shownInTree(app, "Renamed page")).toBe(true)
  // Delete asks first (the platform's alert): Keep leaves the page, Delete takes it.
  let answer = "Keep page"
  const asked: string[] = []
  app.onDialog((dialog) => {
    asked.push(dialog.title ?? "")
    return answer
  })
  await app.press("id:page-actions:Renamed page")
  await app.press("Delete page")
  await until(app, "the delete question", () => asked.length === 1)
  expect(asked[0]).toBe("Delete this page?")
  await app.wait(300)
  expect(app.shows("id:page:Renamed page")).toBe(true)
  answer = "Delete page"
  await app.press("id:page-actions:Renamed page")
  await app.press("Delete page")
  await until(app, "the page deleted", () => !app.shows("id:page:Renamed page"), 10_000)
  expect(app.shows("id:page:Second")).toBe(true)
})

step("deleting the only page leaves no page open, not the welcome document", async () => {
  const app = await launch()
  await pageWith(app, "= Only\n\nAlone\n", "Only")
  await until(app, "Only shown", () => shownInTree(app, "Only"))
  app.onDialog(() => "Delete page")
  await app.press("id:page-actions:Only")
  await app.press("Delete page")
  await until(app, "no page open", () => app.shows("id:no-page"), 10_000)
  expect(app.shows("id:page:Only")).toBe(false)
  expect(app.shows("Welcome to Mycel")).toBe(false)
  // Nothing to save, export or preview.
  expect(app.accessibility("id:save")?.disabled).toBe(true)
  expect(app.shows("id:page-1")).toBe(false)
  // Its New page makes a page and shows it.
  await app.press("id:no-page-new")
  await app.waitFor("id:page:Untitled")
  await until(app, "the new page shown", () => !app.shows("id:no-page") && app.shows("id:editor"))
})

step("page tree works (folder, child page under its parent, breadcrumbs, Ctrl+Alt+B toggles the sidebar)", async () => {
  const app = await launch()
  await notesPage(app)
  await app.press("id:new-folder")
  await app.waitFor("id:page:New folder")
  // A page inside the open one, from its row's menu: the header's crumbs name the parent.
  await app.press("id:page-actions:Notes")
  await app.press("New page inside")
  await app.waitFor("id:page:Untitled")
  await until(app, "the parent's crumb", () => app.shows("id:header-title >> text:Notes"))
  const parent = app.layout("id:page:Notes")
  const child = app.layout("id:page:Untitled")
  expect(parent !== null && child !== null && child.y > parent.y && child.x >= parent.x).toBe(true)
  // The crumb opens the parent.
  await app.press("id:header-title >> text:Notes")
  await until(app, "Notes shown again", () => shownInTree(app, "Notes"))
  await app.keyboard.press("mod+alt+b")
  await app.waitUntil(() => !app.shows("id:sidebar"))
  await app.keyboard.press("mod+alt+b")
  await app.waitFor("id:sidebar")
})

// ---------------------------------------------------------------------------
// Two pages side by side
// ---------------------------------------------------------------------------

/** Whether pane `key`'s title names `title`. */
const paneTitled = (app: App, key: "a" | "b", title: string) => app.shows(`id:pane-title:${key} >> text:${title}`)

step("split view works (Ctrl+\\ splits the page onto both sides, again moves focus)", async () => {
  const app = await launch()
  await notesPage(app)
  await app.keyboard.press("mod+\\")
  await until(app, "the page on both sides", () => paneTitled(app, "a", "Notes") && paneTitled(app, "b", "Notes"), 15_000)
  // The new pane has the focus: the view mode acts on it.
  await app.press("id:view-mode:edit")
  await until(app, "the second pane's preview hidden", () => !app.shows("id:pane:b:preview") && app.shows("id:pane:a:preview"))
  // Ctrl+\ again moves the focus to the other pane instead of splitting further.
  await app.keyboard.press("mod+\\")
  await app.press("id:view-mode:edit")
  await until(app, "the first pane's preview hidden", () => !app.shows("id:pane:a:preview"))
  expect(app.shows("id:pane:b")).toBe(true)
})

step("both panes edit one document (typing on either side appears in both)", async () => {
  const app = await launch()
  await notesPage(app)
  await app.keyboard.press("mod+\\")
  await until(app, "two editors", () => paneTitled(app, "b", "Notes") && app.count("id:editor >> text:Hello") === 2, 15_000)
  const both = (text: string) => app.count(`id:editor >> text:${text}`) === 2
  await app.press("id:pane:b:editor >> text:Hello")
  await app.keyboard.press("end")
  await app.type("id:pane:b:editor >> id:editor", " right")
  await until(app, "the right side's typing in both", () => both("Hello right"), 10_000)
  await app.press("id:pane:a:editor >> text:Hello right")
  await app.keyboard.press("end")
  await app.type("id:pane:a:editor >> id:editor", " left")
  await until(app, "the left side's typing in both", () => both("Hello right left"), 10_000)
  // One pane closes; the other keeps the page.
  await app.press("id:pane-close:b")
  await until(app, "one pane", () => !app.shows("id:pane:b") && app.shows("id:editor >> text:Hello right left"))
})

step("open to the side works (a row's menu opens its page in the second pane)", async () => {
  const app = await launch()
  await notesPage(app)
  await pageWith(app, "= Other\n\nElse\n", "Other")
  await app.press("id:page-actions:Notes")
  await app.press("Open to the side")
  await until(app, "Notes beside Other", () => paneTitled(app, "b", "Notes") && paneTitled(app, "a", "Other"), 15_000)
})

step("narrow screens show one pane at a time (the switch moves the focus)", async () => {
  const app = await launch()
  // `open`'s width of 760 was not kept in a real window (it opened as wide as the others); a resize is.
  await app.setViewport(760, 800)
  await notesPage(app)
  await app.keyboard.press("mod+\\")
  await app.waitFor("id:pane-switch", { timeout: 15_000 })
  await until(app, "only the new pane", () => app.shows("id:pane:b") && !app.shows("id:pane:a"))
  await app.press("id:segment:a")
  await until(app, "only the first pane", () => app.shows("id:pane:a") && !app.shows("id:pane:b"))
})

// ---------------------------------------------------------------------------
// Looks, toasts, references, images and the files rail
// ---------------------------------------------------------------------------

step("dark mode: the app adapts, the paper stays light", async () => {
  const app = await launch()
  await app.setColorScheme("light")
  await until(app, "Mycel's light canvas", () => app.viewStyle("id:shell")?.backgroundColor === "#f6f5f2ff")
  await app.setColorScheme("dark")
  await until(app, "Mycel's dark canvas", () => app.viewStyle("id:shell")?.backgroundColor === "#17181bff")
  await app.waitFor("id:page-1")
  expect(app.viewStyle("id:page-1")?.backgroundColor).toBe("#ffffffff")
})

step("toasts work (shown at the top, dismissed by a tap)", async () => {
  const app = await launch()
  await notesPage(app)
  await app.keyboard.press("enter")
  // Allowing a blocked host says so in a toast.
  await app.paste("id:editor", { text: '#import "@mycel/sdk:0.1.0": request\n\n#request("https://blocked.example/data").status' })
  await app.waitFor("id:blocked-host", { timeout: 20_000 })
  await app.press("id:blocked-host-allow")
  const text = "Pages may fetch from blocked.example now."
  await app.waitFor(`text:${text}`)
  const toast = app.layout(`text:${text}`)
  const window = app.layout("id:shell")
  expect(toast !== null && window !== null && toast.y < window.height * 0.25).toBe(true)
  await app.press(`text:${text}`)
  await until(app, "the toast dismissed", () => !app.shows(`text:${text}`))
})

step("references work (labels as Typst numbers them, @ menu, heading numbers)", async () => {
  const app = await launch()
  await pageWith(app, '#set heading(numbering: "1.")\n\n= Introduction <intro>\n\nSee the start.\n', "Introduction")
  await until(app, `the heading's number (${app.texts().slice(0, 30).join(" | ")})`, () => app.texts().some((t) => t.trim() === "1."), 15_000)
  await app.press("id:editor >> text:See the start.")
  await app.keyboard.press("end")
  await app.type("id:editor", " And ")
  await menu(app, "@intro")
  await app.waitFor("id:option:ref:intro")
  await app.keyboard.press("enter")
  await sourceUntil(app, (t) => t.includes("And @intro"))
  // The reference reads as what it points at.
  await app.waitFor("id:reference", { timeout: 10_000 })
})

step("adding a source works (@ menu → Add a source…, cited, refs.bib in the files rail)", async () => {
  const app = await launch()
  await notesPage(app)
  await app.type("id:editor", " cf. ")
  await menu(app, "@")
  await app.waitFor("id:option:ref::add-source")
  await app.press("id:option:ref::add-source")
  await app.waitFor("id:source-dialog")
  await app.type("id:source-title", "Moss and its friends")
  await app.type("id:source-year", "1994")
  await app.press("id:source-add")
  await until(app, "the dialog closed", () => !app.shows("id:source-dialog"), 10_000)
  await sourceUntil(app, (t) => /cf\. @moss/.test(t))
  // The new .bib is one of the page's files.
  await app.keyboard.press("mod+alt+b")
  await app.waitUntil(() => !app.shows("id:sidebar"))
  await app.waitFor("id:file:refs.bib", { timeout: 10_000 })
})

step("images work (paste) and the files rail lists and opens them", async () => {
  const app = await launch()
  await notesPage(app)
  await app.keyboard.press("enter")
  await app.paste("id:editor", { files: ["icon.png"] })
  await app.waitFor("id:image-picture", { timeout: 15_000 })
  const text = await sourceUntil(app, (t) => t.includes("#image("))
  const name = /#image\("([^"]+)"/.exec(text)?.[1] ?? ""
  expect(name).not.toBe("")
  // The files rail lists the picture; it opens as a preview, main.typ brings the editor back.
  await app.keyboard.press("mod+alt+b")
  await app.waitUntil(() => !app.shows("id:sidebar"))
  await app.waitFor(`id:file:${name}`)
  await app.press(`id:file:${name}`)
  await app.waitFor("id:asset-preview")
  await app.press("id:file:main.typ")
  await app.waitFor("id:editor >> text:Hello")
})

// ---------------------------------------------------------------------------
// Steps not run here (the header says why), under main's names
// ---------------------------------------------------------------------------

const SKIPPED: readonly [string, string][] = [
  ["function block editing works (slash insert, name + named arg)", "deferred: PARITY B, function blocks"],
  ["whole document works", "not built: PARITY C, whole document toggle"],
  ["keyboard toolbar navigation works", "no keyboard focus between toolbar buttons on Linux (PARITY E)"],
  ["PDF export works", "the save dialog shows on the desktop; no test answers it"],
  ["HTML export works", "the save dialog shows on the desktop; no test answers it"],
  ["export works (zip)", "the save dialog shows on the desktop; no test answers it"],
  ["importing the exported zip works (round trip)", "the file chooser shows on the desktop"],
  [".mycel export and import work", "the save dialog and file chooser show on the desktop"],
  ["importing a folder works", "the file chooser shows on the desktop"],
  ["my templates work (zip upload)", "the file chooser shows on the desktop"],
  ["fonts work (added a .ttf to the workspace)", "the file chooser shows on the desktop"],
  ["package cache works (reload)", "a reload is a second launch with a fresh data folder"],
  ["local pages work (reload kept edits)", "a reload is a second launch with a fresh data folder"],
  ["page files survive a reload", "a reload is a second launch with a fresh data folder"],
  ["the layout survives a reload", "a reload is a second launch with a fresh data folder"],
  ["Zotero works", "no stand-in network or key in a real window"],
  ["phones get the mobile layout", "out of scope: desktop only"],
  ["page files in the rail work", "not ported yet"],
  ["dropping files on the sidebar imports them", "not ported yet"],
  ["images work (drop, Image item)", "the drop and the Image item's upload come from the desktop (paste is ported)"],
  ["front matter works", "not ported yet"],
  ["source files work (.bib)", "not ported yet"],
  ["Add a source heads the @ menu and opens with Ctrl+Alt+R", "not ported yet"],
  ["backlinks work ([[ page link, Ctrl-click, linked from)", "not ported yet"],
  ["template gallery works", "not ported yet"],
  ["dragging works", "not ported yet"],
]
for (const [name, why] of SKIPPED) test.skip(`${name} — skipped: ${why}`, () => undefined)
