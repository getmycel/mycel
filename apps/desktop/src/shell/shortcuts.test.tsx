// Main's app shortcuts (`App.vue: onKeydown`, `menu.rs`), each pressed in the whole window and
// seen to do its command's work: every one goes through the one registry (`commands.ts:
// startCommands` binds each registered command's keys). The workspace's pages and the
// system's file dialogs are stood in (no data folder, no dialogs headless).
import { expect, open, test } from "nsh/test"
import { fakeWorkspace } from "../pane/fixture/fakeWorkspace"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const

const NOTES = [{ id: "p1", title: "Notes", source: "= Notes\n\nFirst page text." }]

/** The window on a stand-in workspace (`pages`: Notes; none, and it opens on the starter document). */
async function window(pages = NOTES) {
  const workspace = fakeWorkspace(pages)
  const calls = workspace.calls
  const app = await open("../../App.tsx", {
    ...DESKTOP,
    modules: {
      "mycel-native": {
        ...workspace.members,
        "Pages.create": async (title: string, _parent: string | null, kind: string) => {
          calls.push(`create ${title} ${kind}`)
          return "p1"
        },
        "Files.openDialog": async () => {
          calls.push("open dialog")
          return null
        },
        "Files.saveAs": async () => {
          calls.push("save dialog")
          return null
        },
      },
    },
  })
  await app.waitFor(pages.length ? "id:no-page" : "Welcome to Mycel")
  return { app, calls }
}

const pressedModes = (app: Awaited<ReturnType<typeof open>>) =>
  (app.accessibility("role:toolbar[View mode]")?.children ?? []).map((c) => c.pressed)

test("each app shortcut runs its command in the window, the editor focused or not", async () => {
  const { app, calls } = await window()
  const dismissed = async (selector: string) => {
    await app.keyboard.press("escape")
    await app.waitUntil(() => !app.shows(selector))
  }

  // Ctrl+P: the command palette.
  await app.keyboard.press("mod+p")
  await app.waitFor("id:palette-list")
  await dismissed("id:palette-list")

  // Ctrl+,: Settings.
  await app.keyboard.press("mod+,")
  await app.waitFor("Appearance")
  await app.press("id:settings-close")
  await app.waitUntil(() => !app.shows("Appearance"))

  // Ctrl+/: the keyboard shortcuts.
  await app.keyboard.press("mod+/")
  await app.waitFor("Typing like Typst")
  await dismissed("Typing like Typst")

  // Ctrl+Alt+B: the sidebar goes, and comes back.
  await app.keyboard.press("mod+alt+b")
  await app.waitUntil(() => !app.shows("id:page:Notes"))
  await app.keyboard.press("mod+alt+b")
  await app.waitFor("id:page:Notes")

  // With no page open: Ctrl+O is the system's open dialog; Ctrl+S and Ctrl+Shift+S have nothing to save.
  await app.keyboard.press("mod+o")
  await app.waitUntil(() => calls.includes("open dialog"))
  await app.keyboard.press("mod+s")
  await app.keyboard.press("mod+shift+s")

  // Ctrl+N: a new page, made by the workspace (the stand-in answers with Notes, which shows).
  await app.keyboard.press("mod+n")
  await app.waitUntil(() => calls.includes("create Untitled page"))
  await app.waitFor("First page text.")
  expect(calls).not.toContain("save dialog")

  // Ctrl+Alt+S: the page as Typst source, then as blocks again.
  await app.keyboard.press("mod+alt+s")
  await app.waitFor("id:source-editor")
  await app.keyboard.press("mod+alt+s")
  await app.waitUntil(() => !app.shows("id:source-editor"))

  // From here the block editor has the keyboard focus, and the shortcuts still reach the app.
  await app.press("id:view-mode:edit")
  await app.waitUntil(() => pressedModes(app)[0] === "true")
  await app.press("First page text.")

  // Ctrl+P, in the editor.
  await app.keyboard.press("mod+p")
  await app.waitFor("id:palette-list")
  await dismissed("id:palette-list")

  // Ctrl+Alt+P: the caret's place in the preview, which shows the preview from Editor.
  await app.keyboard.press("mod+alt+p")
  await app.waitUntil(() => pressedModes(app)[1] === "true")

  // Ctrl+\: a second pane beside the first.
  expect(app.shows("id:pane:b")).toBe(false)
  await app.keyboard.press("mod+\\")
  await app.waitFor("id:pane:b")

  // Ctrl+M: the menu bar is hidden (main's notice), and Ctrl+M brings it back.
  await app.keyboard.press("mod+m")
  await app.waitFor("Menu bar hidden. Alt shows it once, Ctrl+M brings it back.")
  await app.waitUntil(() => !app.shows("File"))
  await app.keyboard.press("mod+m")
  await app.waitFor("File")
})

test("Ctrl+W closes the window, once nothing unsaved is lost", async () => {
  const { app } = await window()
  expect(app.windowIds()).toContain("main")
  await app.keyboard.press("mod+w")
  await app.waitUntil(() => !app.windowIds().includes("main"))
})

// A workspace with no pages opens on the starter document: an unsaved document's Save asks
// where, in the system's save dialog, as Save As does.
test("Ctrl+S and Ctrl+Shift+S on the starter document open the save dialog", async () => {
  const { app, calls } = await window([])
  await app.keyboard.press("mod+s")
  await app.waitUntil(() => calls.filter((c) => c === "save dialog").length === 1)
  await app.keyboard.press("mod+shift+s")
  await app.waitUntil(() => calls.filter((c) => c === "save dialog").length === 2)
})

// Ctrl+Q is the platform's own (NSH refuses to bind it: "it quits the app"), so the window
// hears it as the platform's quit request, which goes through the unsaved-changes guard.
// Headless, pressing it does nothing: the driver plays the request itself.
test("Ctrl+Q, the platform's quit request, quits once nothing unsaved is lost", async () => {
  const { app } = await window()
  await app.quitRequest()
  await app.waitUntil(() => app.quit())
})
