// The Library, the template gallery and the notices as a user meets them. The workspace's own
// library lives in the test's memory (`fixture/fakeLibrary.ts`: the headless runner has no data
// folder); the Typst calls under it are Rust's, real.
import { expect, open, test } from "nsh/test"
import { fakeLibrary } from "./fixture/fakeLibrary"

const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const
const fixture = (lib = fakeLibrary(), extra: object = {}) =>
  open("./fixture/LibraryApp.tsx", { ...DESKTOP, modules: { "mycel-native": lib.members }, ...extra })

test("the Templates tab says there are none, uploads a .zip, a folder, and removes one", async () => {
  const lib = fakeLibrary()
  const app = await fixture(lib)
  await app.press("id:open-library")
  await app.waitFor("id:templates-empty")
  await app.waitFor("No templates of your own yet.")

  app.onPick(() => [{ name: "thesis.zip", data: new Uint8Array([80, 75, 3, 4]) }])
  await app.press("id:upload-zip")
  await app.waitFor("id:template:@local/thesis:0.1.0")
  await app.waitFor("Added thesis 0.1.0. It is in New from template now.")
  expect(lib.calls).toContain("addPackage(thesis.zip, 4 bytes)")

  lib.folder = { spec: "@local/report:1.2.0", name: "report", version: "1.2.0", description: "Reports", isTemplate: false, addedAt: 2 }
  await app.press("id:upload-folder")
  await app.waitFor("id:template:@local/report:1.2.0")
  await app.waitFor('A package without a starter: use it with #import "@local/report:1.2.0"')

  await app.press("id:remove-template:@local/thesis:0.1.0")
  await app.waitFor("Removed thesis 0.1.0. Pages that use it keep their content.")
  await app.waitUntil(() => !app.shows("id:template:@local/thesis:0.1.0"))
  expect(app.shows("id:template:@local/report:1.2.0")).toBe(true)
})

test("a package that isn't one is refused with the reason, and the list stays", async () => {
  const app = await fixture()
  await app.press("id:open-library")
  app.onPick(() => [{ name: "broken.zip", data: new Uint8Array([1]) }])
  await app.press("id:upload-zip")
  await app.waitFor("Couldn't upload: broken.zip has no typst.toml")
  expect(app.shows("id:templates-empty")).toBe(true)
})

test("the Fonts tab lists fonts, adds font files, leaves out what isn't one and removes one", async () => {
  const lib = fakeLibrary()
  const app = await fixture(lib)
  await app.press("id:open-fonts")
  await app.waitFor("No fonts added yet.")
  app.onPick(() => [
    { name: "Aptos-Bold.ttf", data: new Uint8Array([0, 1, 0, 0]) },
    { name: "notes.txt", data: new Uint8Array([1]) },
  ])
  await app.press("id:add-fonts")
  await app.waitFor("id:font:Aptos-Bold.ttf")
  await app.waitFor("Added 1 font. Left out: notes.txt.")
  await app.press("id:remove-font:Aptos-Bold.ttf")
  await app.waitFor("Removed Aptos-Bold.ttf. Pages stop using it after the app restarts.")
  await app.waitUntil(() => !app.shows("id:font:Aptos-Bold.ttf"))
})

test("a font that isn't a font says why", async () => {
  const app = await fixture()
  await app.press("id:open-fonts")
  app.onPick(() => [{ name: "empty.ttf", data: new Uint8Array([]) }])
  await app.press("id:add-fonts")
  await app.waitFor("Couldn't add the fonts: empty.ttf (Typst can't read it) isn't a font Typst can read.")
})

test("the Library remembers its tab, and the tabs switch", async () => {
  const app = await fixture()
  await app.press("id:open-plugins")
  await app.waitFor("Install a plugin")
  await app.press("id:library-close")
  await app.waitUntil(() => !app.shows("id:library-close"))
  await app.press("id:open-library")
  await app.waitFor("Templates")
  await app.waitFor("Install a plugin")
  await app.press("Fonts")
  await app.waitFor("id:fonts-empty")
})

test("the Library's Plugins tab lists the plugins that come with Mycel, installs one after a review, and removes it", async () => {
  const lib = fakeLibrary()
  const app = await fixture(lib)
  await app.press("id:open-plugins")
  // Built into the app: read from Rust's own list, not faked.
  await app.waitFor("id:plugin:@mycel/github-card:0.2.0")
  await app.waitFor("Comes with Mycel")

  await app.type("id:plugin-spec", "not a spec")
  await app.press("id:check-plugin")
  await app.waitFor("Enter a package like @preview/name:0.1.0 or @local/name:0.1.0.")

  await app.clear("id:plugin-spec")
  await app.type("id:plugin-spec", "@mycel/github-card:0.2.0")
  await app.press("id:check-plugin")
  await app.waitFor("id:plugin-review")
  await app.waitFor("It may fetch data from: api.github.com")
  await app.waitFor("Commands: GitHub repo card, GitHub issue or PR card")
  expect(lib.calls).toEqual([])
  await app.press("id:install-plugin")
  await app.waitFor("Installed @mycel/github-card:0.2.0. Its commands are in the # menu.")
  expect(lib.calls).toEqual(["installPlugin(@mycel/github-card:0.2.0)"])
  expect(lib.plugins.length).toBe(1)
  await app.waitFor("id:remove-plugin:@mycel/github-card:0.2.0")
  await app.press("id:remove-plugin:@mycel/github-card:0.2.0")
  await app.waitUntil(() => !app.shows("id:remove-plugin:@mycel/github-card:0.2.0"))
})

test("a review can be cancelled, and a package Typst can't read says so", async () => {
  const app = await fixture()
  await app.press("id:open-plugins")
  await app.type("id:plugin-spec", "@mycel/github-card:0.2.0")
  await app.press("id:check-plugin")
  await app.waitFor("id:plugin-review")
  await app.press("id:cancel-plugin")
  await app.waitUntil(() => !app.shows("id:plugin-review"))
  await app.clear("id:plugin-spec")
  await app.type("id:plugin-spec", "@local/nothing-here:9.9.9")
  await app.press("id:check-plugin")
  await app.waitUntil(() => app.shows("id:plugins-status"))
  expect(app.shows("id:plugin-review")).toBe(false)
})

test("sites pages may fetch from are listed and can be stopped", async () => {
  const lib = fakeLibrary({ hosts: ["api.example.org", "data.example.net"] })
  const app = await fixture(lib)
  await app.press("id:open-plugins")
  await app.waitFor("Sites pages may fetch from")
  await app.waitFor("id:host:api.example.org")
  await app.press("id:forget-host:api.example.org")
  await app.waitUntil(() => !app.shows("id:host:api.example.org"))
  expect(app.shows("id:host:data.example.net")).toBe(true)
  expect(lib.hosts).toEqual(["data.example.net"])
})

test("a refused host asks once, Allow keeps it and says so, Not now sets it aside", async () => {
  const lib = fakeLibrary()
  const app = await fixture(lib)
  await app.press("id:block-host")
  await app.waitFor("A page wants to fetch data from api.example.org. Allow it?")
  await app.press("id:blocked-host-dismiss")
  await app.waitUntil(() => !app.shows("id:blocked-host"))

  await app.press("id:block-host")
  await app.wait(100)
  // Said no to this session: it isn't asked about again.
  expect(app.shows("id:blocked-host")).toBe(false)
  expect(lib.hosts).toEqual([])
})

test("Allow takes the host into the library and the bar goes", async () => {
  const lib = fakeLibrary()
  const app = await fixture(lib)
  await app.press("id:block-host")
  await app.press("id:blocked-host-allow")
  await app.waitFor("Pages may fetch from api.example.org now.")
  await app.keyboard.press("escape")
  await app.waitUntil(() => !app.shows("Pages may fetch from api.example.org now."))
  await app.waitUntil(() => !app.shows("id:blocked-host"))
  expect(lib.hosts).toEqual(["api.example.org"])
  await app.press("id:open-plugins")
  await app.waitFor("id:host:api.example.org")
})

test("a page that asks for a font nobody has shows the notice; Add font… opens the Fonts tab with the same words", async () => {
  const app = await fixture()
  await app.press("id:miss-fonts")
  await app.waitFor("This page asks for Aptos, which isn't available.")
  await app.press("id:missing-fonts-add")
  await app.waitFor("id:add-fonts")
  await app.waitFor("This page asks for Aptos, which isn't available. Add the font files to use it.")
})

test("Dismiss hides the font notice until the list changes", async () => {
  const app = await fixture()
  await app.press("id:miss-fonts")
  await app.press("id:missing-fonts-dismiss")
  await app.waitUntil(() => !app.shows("id:missing-fonts"))
})

const INDEX = "https://packages.typst.org/preview/index.json"
const entry = (name: string, version: string, extra: object = {}) => ({
  name,
  version,
  description: `The ${name} template`,
  keywords: ["paper"],
  categories: ["thesis"],
  template: { path: "template", entrypoint: "main.typ" },
  ...extra,
})
/** A package index with two versions of one template, one more, and a package that isn't a template. */
const index = [entry("ieee", "0.1.0"), entry("ieee", "0.2.0"), entry("letter", "1.0.0", { categories: ["letters"], keywords: [] }), { name: "cetz", version: "0.3.0" }]
const network = { [`GET ${INDEX}`]: { body: index } }
/** Rust's starter, faked: a package named `multi` has two. */
const starters = {
  "Typst.templateStarter": async (spec: string, entrypoint: string | null) => ({
    entrypoint: entrypoint ?? "main.typ",
    source: `// ${spec} ${entrypoint ?? "main.typ"}`,
    files: [],
    starters: spec.includes("multi")
      ? [
          { name: "Thesis", entrypoint: "thesis.typ", thumbnail: null },
          { name: "Report", entrypoint: "report.typ", thumbnail: null },
        ]
      : [],
  }),
}
const withStarters = (lib = fakeLibrary()) => ({ ...lib.members, ...starters })

test("the gallery lists Typst Universe's templates once each, filters by every word typed, and starts a page from a card", async () => {
  const lib = fakeLibrary()
  const app = await open("./fixture/LibraryApp.tsx", { ...DESKTOP, network, modules: { "mycel-native": withStarters(lib) } })
  await app.press("id:open-gallery")
  await app.waitFor("2 templates")
  await app.waitFor("id:card:@preview/ieee:0.2.0")
  expect(app.shows("id:card:@preview/ieee:0.1.0")).toBe(false)
  expect(app.shows("id:card:@preview/cetz:0.3.0")).toBe(false)

  await app.type("id:gallery-search", "letters")
  await app.waitUntil(() => !app.shows("id:card:@preview/ieee:0.2.0"))
  await app.waitFor("1 templates")
  await app.clear("id:gallery-search")
  await app.type("id:gallery-search", "paper thesis")
  await app.waitFor("id:card:@preview/ieee:0.2.0")
  expect(app.shows("id:card:@preview/letter:1.0.0")).toBe(false)

  await app.press("id:card:@preview/ieee:0.2.0")
  await app.waitFor("created from @preview/ieee:0.2.0: main.typ")
  await app.waitUntil(() => !app.shows("id:gallery-search"))
})

test("the gallery's own templates are cards too, and Manage in Library… opens the Library on Templates", async () => {
  const lib = fakeLibrary({
    packages: [
      { spec: "@local/thesis:0.1.0", name: "thesis", version: "0.1.0", description: "Mine", isTemplate: true, addedAt: 1 },
      { spec: "@local/lib:1.0.0", name: "lib", version: "1.0.0", description: "Helpers", isTemplate: false, addedAt: 1 },
    ],
  })
  const app = await open("./fixture/LibraryApp.tsx", { ...DESKTOP, network, modules: { "mycel-native": withStarters(lib) } })
  await app.press("id:open-gallery")
  await app.waitFor("id:card:@local/thesis:0.1.0")
  await app.waitFor("id:card:@local/lib:1.0.0")
  await app.press("id:card:@local/thesis:0.1.0")
  await app.waitFor("created from @local/thesis:0.1.0: main.typ")

  await app.press("id:open-gallery")
  await app.press("id:gallery-manage")
  await app.waitFor("id:upload-zip")
  await app.waitFor("id:template:@local/thesis:0.1.0")
})

test("a package with several starters asks which; Cancel starts nothing, Create page starts the chosen one", async () => {
  const app = await open("./fixture/LibraryApp.tsx", {
    ...DESKTOP,
    network: { [`GET ${INDEX}`]: { body: [entry("multi", "1.0.0")] } },
    modules: { "mycel-native": withStarters() },
  })
  await app.press("id:open-gallery")
  await app.press("id:card:@preview/multi:1.0.0")
  await app.waitFor("Which template?")
  await app.waitFor("@preview/multi:1.0.0 has 2 templates.")
  await app.press("id:starter-cancel")
  await app.waitUntil(() => !app.shows("id:starter-create"))
  expect(app.shows("id:created")).toBe(true)
  await app.waitFor("no page yet")

  await app.press("id:open-gallery")
  await app.press("id:card:@preview/multi:1.0.0")
  await app.waitFor("Which template?")
  await app.press("id:starter-list:report.typ")
  await app.press("id:starter-create")
  await app.waitFor("created from @preview/multi:1.0.0: report.typ")
})

test("offline the gallery shows the list saved last time and says so", async () => {
  const saved = { templates: [{ name: "ieee", version: "0.2.0", spec: "@preview/ieee:0.2.0", description: "Old", keywords: [], categories: [], thumbnailUrl: null }], savedAt: Date.UTC(2026, 10, 1) }
  const app = await open("./fixture/LibraryApp.tsx", {
    ...DESKTOP,
    network: { [`GET ${INDEX}`]: { error: "offline" } },
    storage: { "mycel:template-catalog": JSON.stringify(saved) },
    modules: { "mycel-native": withStarters() },
  })
  await app.press("id:open-gallery")
  await app.waitFor("id:gallery-offline")
  await app.waitFor("id:card:@preview/ieee:0.2.0")
})

test("offline with nothing saved says why there are no templates", async () => {
  const app = await open("./fixture/LibraryApp.tsx", { ...DESKTOP, network: { [`GET ${INDEX}`]: { error: "offline" } }, modules: { "mycel-native": withStarters() } })
  await app.press("id:open-gallery")
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Couldn't load templates:")))
})

test("a starter that Typst Universe can't give is told in a dialog, not thrown", async () => {
  const members = { ...fakeLibrary().members, "Typst.templateStarter": async () => { throw new Error("not a template") } }
  const app = await open("./fixture/LibraryApp.tsx", { ...DESKTOP, network, modules: { "mycel-native": members } })
  await app.press("id:open-gallery")
  await app.press("id:card:@preview/ieee:0.2.0")
  await app.waitFor("Couldn't start a page from @preview/ieee:0.2.0: not a template")
})

test("Template options: the form comes from the template's signature and Save writes only what was set", async () => {
  const app = await fixture()
  await app.press("id:open-options")
  await app.waitFor("Template options")
  await app.waitFor("id:option-input:paper")
  await app.waitFor("Leave a field empty for the template's default.")
  await app.type("id:option-input:paper", "\"a5\"")
  await app.press("id:options-save")
  await app.waitUntil(() => !app.shows("id:options-save"))
  const saved = JSON.parse(app.texts().find((t) => t.startsWith("[")) ?? "[]") as { name: string; value: string }[]
  expect(saved.map((a) => a.name)).toEqual(["paper"])
  expect(saved[0]!.value).toBe("\"a5\"")
})


test("a document with its own layout has no options, and the dialog says so", async () => {
  const app = await fixture()
  await app.press("id:own-layout")
  await app.press("id:open-options")
  await app.waitFor("id:options-own-layout")
  expect(app.shows("id:options-save")).toBe(false)
})
