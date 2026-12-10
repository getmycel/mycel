// Screenshots of the main screens in a real Linux window, light and dark, for
// the design review (DESIGN.md, "Screenshot review"). They assert only that
// each state was reached; the pictures are for looking at.
//
//   ../../scripts/build-lock.sh nsh-vue test --target linux screenshots.test.tsx
//
// The pictures land in screenshots/{light,dark}/ (created before the run:
// `mkdir -p screenshots/light screenshots/dark`). Real windows only: headless
// every test here reports skipped (`src/smoke/realWindow.ts`). Each run opens
// the app on a fresh data folder of its own under the system's temp folder,
// never the user's.
import { open, test, type App, type ColorScheme } from "nsh/test"
import { realWindow } from "./src/smoke/realWindow"

const REAL = await realWindow("./src/smoke/Probe.tsx")
const declare = REAL ? test : test.skip
/** A run makes pages and compiles them live: slow. */
const LONG = 240_000
/** Popups grow at `slow` (360 ms) and panels glide at `base` (240 ms): let them settle before a picture. */
const SETTLE = 700
// 1080 points wide, as the smoke test: KWin may put the window on the desktop's
// narrowest screen, 1080 wide, and the layout must not change between runs.
const WINDOW = { platform: "linux", width: 1080, height: 800, network: "live" } as const

/** A page with a heading, a paragraph, a list, a table and math (inline and display). */
const FIELD_NOTES = `= Field notes

Observations from the spring survey of the north slope.

- Moss on the north face
- Lichen on granite
- Fungi after the rain

#table(
  columns: 3,
  [*Site*], [*Species*], [*Count*],
  [A], [Moss], [12],
  [B], [Lichen], [7],
  [C], [Fungi], [3],
)

The growth rate is $r = (ln N_t - ln N_0) / t$, and the total:

$ sum_(i=1)^n x_i = integral_0^1 f(x) dif x $
`

/** Waits until `ok()` holds; a failure names `what`. */
async function until(app: App, what: string, ok: () => boolean, timeout = 10_000): Promise<void> {
  try {
    await app.waitUntil(ok, { timeout })
  } catch (error) {
    throw new Error(`${what}: never happened (${(error as Error).message.split(";")[0]})`)
  }
}

/** The open page's Typst becomes `text` (the Typst view, pasted, back to blocks); resolves once its row is `title`. */
async function fill(app: App, text: string, title: string): Promise<void> {
  await app.waitUntil(() => app.enabled("id:source-switch:a:typst"))
  await app.press("id:source-switch:a:typst")
  await app.waitFor("id:source-editor")
  await app.clear("id:source-editor")
  await app.paste("id:source-editor", { text })
  await app.press("id:source-switch:a:blocks")
  await app.waitUntil(() => !app.shows("id:source-editor"))
  await app.waitFor(`id:page:${title}`, { timeout: 15_000 })
}

/** The preview compiled what it shows. */
async function compiled(app: App): Promise<void> {
  await app.waitFor("id:page-1", { timeout: 60_000 })
  await until(app, "a finished compile", () => !app.shows("id:compiling"), 30_000)
}

function screens(scheme: ColorScheme): void {
  declare(`screenshots (${scheme})`, async () => {
    const dir = `screenshots/${scheme}`
    const app = await open("./App.tsx", { ...WINDOW, colorScheme: scheme })
    const shot = async (name: string) => {
      await app.wait(SETTLE)
      await app.screenshot(`${dir}/${name}.png`)
    }
    try {
      // 1. The empty workspace: no pages yet, the welcome document open.
      await compiled(app)
      await shot("01-empty-workspace")

      // 2. A page with a heading, a list, a table and math, editor and preview side by side.
      await app.press("id:new-page")
      await app.waitFor("id:page:Untitled")
      await fill(app, FIELD_NOTES, "Field notes")
      await app.press("id:view-mode:split")
      await compiled(app)
      await shot("02-page-split")

      // 3. Source mode: the page's Typst over its blocks.
      await app.press("id:source-switch:a:typst")
      await app.waitFor("id:source-editor")
      await shot("03-source-mode")
      await app.press("id:source-switch:a:blocks")
      await app.waitUntil(() => !app.shows("id:source-editor"))

      // 4. The command palette.
      await app.keyboard.press("mod+p")
      await app.waitFor("id:palette-list")
      await shot("04-command-palette")
      await app.keyboard.press("escape")
      await app.waitUntil(() => !app.shows("id:palette-list"))

      // 5. A dialog: Settings.
      await app.keyboard.press("mod+,")
      await app.waitFor("Appearance")
      await shot("05-settings-dialog")
      await app.press("id:settings-close")
      await app.waitUntil(() => !app.shows("Appearance"))

      // 6. The sidebar with a nested page tree: Field notes > Survey > Plots, and Sites beside Survey.
      await app.press("id:page-actions:Field notes")
      await app.press("New page inside")
      await app.waitFor("id:page:Untitled")
      await fill(app, "= Survey\n\nThe survey's own notes.\n", "Survey")
      await app.press("id:page-actions:Survey")
      await app.press("New page inside")
      await app.waitFor("id:page:Untitled")
      await fill(app, "= Plots\n\nOne plot per site.\n", "Plots")
      await app.press("id:page-actions:Field notes")
      await app.press("New page inside")
      await app.waitFor("id:page:Untitled")
      await fill(app, "= Sites\n\nWhere we looked.\n", "Sites")
      await app.press("id:page:Field notes")
      await compiled(app)
      await shot("06-sidebar-tree")

      // 7. The page's files in the rail.
      await app.press("id:page-actions")
      await app.press("Files…")
      await app.waitFor("id:add-files")
      await shot("07-files-rail")
    } catch (error) {
      await app.screenshot(`${dir}/failed.png`).catch(() => undefined)
      throw error
    }
  }, LONG)
}

screens("light")
screens("dark")
