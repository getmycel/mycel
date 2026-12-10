// The update flow as a user meets it: Help > Check for Updates…, the notice under the header, and
// Update and restart. `nsh/updater` is stood in for (a headless run has no release feed); the
// unstubbed check is the development run's own answer.
import { expect, open, test } from "nsh/test"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const
const fixture = (updater?: Record<string, (...args: any[]) => unknown>) =>
  open("../library/fixture/LibraryApp.tsx", { ...DESKTOP, ...(updater ? { modules: { "nsh/updater": updater } } : {}) })

const found = { version: "9.9.9", notes: "Faster compiles.", url: "https://example.org/mycel-9.9.9.tar.gz", canInstall: true, shell: false }

test("a development run has no feed and is told it is the latest version", async () => {
  const app = await fixture()
  await app.press("id:check-updates")
  await app.waitFor("id:update-message")
  await app.waitUntil(() => app.texts().some((t) => /^Mycel .* is the latest version\.$/.test(t)))
  await app.press("id:update-close")
  await app.waitUntil(() => !app.shows("id:update-close"))
  expect(app.shows("id:update-notice")).toBe(false)
})

test("an unreachable feed says so", async () => {
  const app = await fixture({ checkForUpdate: async () => { throw new Error("the update feed isn't reachable") } })
  await app.press("id:check-updates")
  await app.waitFor("Couldn't check for updates: the update feed isn't reachable")
})

test("a newer version shows its notes, a notice under the header and Later sets it aside", async () => {
  const app = await fixture({ checkForUpdate: async () => found })
  await app.press("id:check-updates")
  await app.waitFor("Mycel 9.9.9 is available. Faster compiles.")
  await app.waitFor("Update available")
  await app.waitFor("Mycel 9.9.9 is available.")
  await app.press("id:update-later")
  await app.waitUntil(() => !app.shows("id:update"))
  expect(app.shows("id:update-notice")).toBe(false)
})

test("Update and restart downloads, installs and restarts", async () => {
  const calls: string[] = []
  const app = await fixture({
    checkForUpdate: async () => found,
    downloadUpdate: async () => void calls.push("download"),
    installAndRestart: async () => void calls.push("install"),
  })
  await app.press("id:check-updates")
  await app.press("id:update-install")
  await app.waitUntil(() => calls.length === 2)
  expect(calls).toEqual(["download", "install"])
})

test("a failed download is said in the dialog and the update stays on offer", async () => {
  const app = await fixture({
    checkForUpdate: async () => found,
    downloadUpdate: async () => { throw new Error("the download didn't match its signature") },
  })
  await app.press("id:check-updates")
  await app.press("id:update-install")
  await app.waitFor("Couldn't update Mycel: the download didn't match its signature")
})

test("where the app can't install itself, Download opens the release page", async () => {
  const app = await fixture({ checkForUpdate: async () => ({ ...found, canInstall: false }) })
  await app.press("id:check-updates")
  await app.waitFor("Download")
  await app.press("id:update-install")
  await app.waitUntil(() => app.openedUrls().length === 1)
  expect(app.openedUrls()).toEqual(["https://example.org/mycel-9.9.9.tar.gz"])
})

test("the quiet check after start shows the notice and nothing else", async () => {
  const app = await open("../library/fixture/LibraryApp.tsx", { ...DESKTOP, clock: {}, modules: { "nsh/updater": { checkForUpdate: async () => found } } })
  expect(app.shows("id:update-notice")).toBe(false)
  await app.wait(10_500)
  await app.waitFor("id:update-notice")
  await app.waitFor("Update and restart")
  expect(app.shows("id:update")).toBe(false)
})
