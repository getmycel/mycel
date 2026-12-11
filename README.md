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
  (Ctrl/⌘+,) or following the system. A theme is one JSON file in
  [mycel-themes](https://github.com/getmycel/mycel-themes),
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

You need Rust (stable), nsh 0.9, the nsh-vue compiler and curl. No Bun or Node: Cargo and nsh
fetch the libraries, plugins and themes.

```sh
scripts/fonts.sh                      # the font store the app ships, in fonts/store/
```

The desktop app is in `apps/desktop`. Its
[README](apps/desktop/README.md) has the setup and the commands to run, test and package it
(`nsh-vue dev`, `nsh-vue test`, `nsh-vue package`). A `v*` tag builds the Linux release
(`.github/workflows/release.yml`). An Android app
will be the same NSH app once it is ready.

Tests:

```sh
(cd apps/desktop/ext/mycel-native && cargo clippy --all-targets -- -D warnings)
(cd apps/desktop && nsh-vue test)          # the desktop app, its Rust tests included
```

## Layout

| Path | What |
|---|---|
| `apps/desktop` | The desktop app: Native Shell + nsh-vue, with the native Typst engine |
| `fonts` | The font store's file list and index ([`fonts/README.md`](fonts/README.md)) |

The rest of Mycel is in its own repositories, which this one pins:

| Repository | What |
|---|---|
| [mycel-core](https://github.com/getmycel/mycel-core) | The libraries: the block document model and its conversion to and from `.typ`, the Typst `World` and compile engine, `.docx` and Markdown import, and the `@mycel/sdk` Typst package (cargo git dependencies) |
| [mycel-plugins](https://github.com/getmycel/mycel-plugins) | Mycel's plugins, Typst packages with `[tool.mycel]` (a cargo git dependency) |
| [mycel-themes](https://github.com/getmycel/mycel-themes) | The colour themes (an NSH dependency) |
| [mycel-web](https://github.com/getmycel/mycel-web) | The web app, its OpenCloud integration and the getmycel.dev landing page |

Design notes are in [`docs/PLAN.md`](docs/PLAN.md) and the current state in
[`docs/PROGRESS.md`](docs/PROGRESS.md).

## License

- **The app** (`apps/desktop`, and the server to come):
  [AGPL-3.0-or-later](LICENSE). You can self-host and change it; if you run a modified
  version as a service for others, you share your changes.
- **The libraries** ([mycel-core](https://github.com/getmycel/mycel-core)), the `@mycel/sdk`
  Typst package, the plugins ([mycel-plugins](https://github.com/getmycel/mycel-plugins)), and
  the Typst files compiled with your documents (`default-template.typ`,
  `preview-checkboxes.typ`): [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option.
  The themes ([mycel-themes](https://github.com/getmycel/mycel-themes)) are MIT.

Your documents and everything you export are yours. Fonts in the font store and templates or
packages from Typst Universe keep their own licenses.
