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
// - Toasts: the NSH app has no toasts; messages go to the status line and the
//   one live region (`id:announced`), checked where the smoke checks toasts.
import { expect, open, test, type App } from "nsh/test"
import { PIN_HOLD } from "./src/pane/rail"
import { realWindow } from "./src/smoke/realWindow"

const REAL = await realWindow("./src/smoke/Probe.tsx")
/** A step that runs in a real window and reports skipped headless. */
const step = REAL ? test : test.skip
/** The longest a step may take: a live compile with Universe packages is slow. */
const LONG = 120_000

// 1080 points wide: KWin puts the test window on any of the desktop's screens, and the
// narrowest here is 1080 wide (a wider window is cut to it, and the layout would
// change from run to run).
const DESKTOP = { platform: "linux", width: 1080, height: 800, network: "live" } as const

/** The app in a window, once the welcome document compiled. */
async function launch(options: { width?: number; height?: number } = {}): Promise<App> {
  const app = await open("./App.tsx", { ...DESKTOP, ...options })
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
}, LONG)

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
}, LONG)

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
}, LONG)
