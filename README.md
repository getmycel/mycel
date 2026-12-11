# Mycel

A self-hosted, **Typst-native** workspace for notes and documents. You write pages in a block
editor, Typst typesets them as you type, and every page is a plain `.typ` file underneath: it
compiles with the regular `typst` CLI and works with Typst Universe templates and packages.

This repository is Mycel's native Linux desktop app, built with [Native Shell](https://github.com/longbridge/nsh) (NSH): native GTK
views instead of a WebView, its screens written in Vue through
[nsh-vue](https://github.com/Snoozyman/nsh-vue), and the native Typst engine. macOS, Windows and
Android come later. The web app (Typst compiled to WebAssembly, in a Web Worker) is
[getmycel/mycel-web](https://github.com/getmycel/mycel-web), and the libraries both use are
[getmycel/mycel-core](https://github.com/getmycel/mycel-core).

> **Status: early.** The local single-user editor works offline on the Linux desktop and in the browser.
> The server (sync, collaboration, accounts) is the next milestone.

## Get it

- **In the browser:** [app.getmycel.dev](https://app.getmycel.dev) ([mycel-web](https://github.com/getmycel/mycel-web)).
- **On Linux:** an AppImage, `.deb` or `.rpm` from the
  [latest release](https://github.com/getmycel/mycel/releases/latest). The app updates itself
  from the releases.

![Editing a page with the Typst preview beside it](docs/images/split.png)

## What it does

- **Block editor that round-trips to Typst.** Headings, lists, tasks, tables, math, code, images
  and raw Typst are blocks; any Typst call becomes a block you can edit as source. Math and
  calls render in place, with the document's template.
- **Live preview.** Edit, split or preview-only. Click anything in the preview to jump to its
  block.
- **Templates.** Start a page from any of the ~900 templates on
  [Typst Universe](https://typst.app/universe), or upload your own. A template's options appear
  as fields at the top of the page.
- **References and backlinks.** `@` inserts citations from the page's `.bib` files and
  references to labels; pages link to each other and show what links to them.
- **Plugins** are Typst packages with a `[tool.mycel]` section: commands in the `#` menu, and
  network access only to the hosts they declare.
- **Export** to PDF, HTML, portable `.typ` (or a `.zip` with its files), or a `.mycel` bundle
  that carries the page, its files and every package it uses, so it compiles offline.
- **Desktop:** open and save `.typ` and `.mycel` files, which reload when they change on disk;
  system fonts; native menus.
- **Themes.** Mycel Light and Dark plus the four Catppuccin flavours, chosen in Settings
  (Ctrl/⌘+,) or following the system. A theme is one JSON file in [`themes/`](themes/README.md),
  and every colour drawn as text is checked for 4.5:1 contrast.
- **Works offline.** Pages live in SQLite as Yjs documents (IndexedDB in the browser), so
  sync can attach to the same data later.

<table>
  <tr>
    <td><img src="docs/images/editor.png" alt="The editor with the contents panel"></td>
    <td><img src="docs/images/split-dark.png" alt="Dark mode"></td>
  </tr>
  <tr>
    <td><img src="docs/images/split-catppuccin.png" alt="The Catppuccin Mocha theme"></td>
    <td align="center" rowspan="2"><img src="docs/images/mobile.png" alt="The phone layout" width="260"></td>
  </tr>
  <tr>
    <td><img src="docs/images/gallery.png" alt="Starting a page from a Typst Universe template"></td>
  </tr>
</table>

## Building

You need Rust (stable), [Bun](https://bun.sh), nsh 0.9 and the nsh-vue compiler.

```sh
git submodule update --init           # the libraries, in core/
bun install
bun run fonts                         # the font store the app ships, in fonts/store/
```

The desktop app is in `apps/desktop`. Its
[README](apps/desktop/README.md) has the setup and the commands to run, test and package it
(`nsh-vue dev`, `nsh-vue test`, `nsh-vue package`). A `v*` tag builds the Linux release
(`.github/workflows/release.yml`). An Android app
will be the same NSH app once it is ready.

The landing page, getmycel.dev (a Cloudflare Worker with static assets, deployed with Wrangler):

```sh
(cd apps/site && bun run deploy)
```

Tests:

```sh
(cd apps/desktop/ext/mycel-native && cargo clippy --all-targets -- -D warnings)
(cd apps/desktop && nsh-vue test)          # the desktop app, its Rust tests included
```

## Layout

The libraries are in their own repository,
[mycel-core](https://github.com/getmycel/mycel-core), included here as the `core/` submodule.
Clone with `git clone --recurse-submodules` (or run `git submodule update --init`).

| Path | What |
|---|---|
| `core/crates/doc-model` | The block document model and the conversion between blocks and `.typ` |
| `core/crates/typst-world` | The Typst `World`, package store, fonts and the compile engine |
| `core/crates/convert` | `.docx` and Markdown import |
| `core/sdk`, `core/plugins` | The `@mycel/sdk` Typst package plugins build on, and plugins (Typst packages with `[tool.mycel]`) |
| `apps/desktop` | The desktop app: Native Shell + nsh-vue, with the native Typst engine |
| `apps/site` | getmycel.dev, the landing page, on Cloudflare Workers |
| `themes` | The colour themes |

Design notes are in [`docs/PLAN.md`](docs/PLAN.md) and the current state in
[`docs/PROGRESS.md`](docs/PROGRESS.md).

## License

- **The app** (`apps/desktop`, `apps/site`, and the server to come):
  [AGPL-3.0-or-later](LICENSE). You can self-host and change it; if you run a modified
  version as a service for others, you share your changes.
- **The libraries** ([mycel-core](https://github.com/getmycel/mycel-core): the crates and
  packages under `core/`), the `@mycel/sdk` Typst package, the
  built-in plugins, and the Typst files compiled with your documents (`default-template.typ`,
  `preview-checkboxes.typ`): [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option.

Your documents and everything you export are yours. Fonts in the font store and templates or
packages from Typst Universe keep their own licenses.
