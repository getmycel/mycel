# Option: Native Shell (NSH) for desktop and mobile

- **Status:** evaluated, **not adopted** for now, but a **serious candidate** after a working spike (2026-11-30)
- **Decision:** keep Tauri 2 + Vue 3 + Tiptap (see `../PLAN.md`). NSH is worth a deeper spike on
  Mycel's custom nodes and collaboration before any switch (see "Spike" below).
- **Evidence:** the nsh.dev docs, release notes, GitHub README, the generated `.d.ts` types, and a
  spike app (below).

## What NSH is (as of v0.7.2, 2026-11-27)
- **What it is:** "a native UI framework for iOS, Android, macOS, Windows, Linux and the web, built in Rust" ([longbridge/nsh](https://github.com/longbridge/nsh)).
- **Maintainer and licence:** Longbridge. The code is Apache-2.0.
- **Activity:** about 3.7k stars. v0.7.0 contained 606 PRs from 76 contributors.
- **Stability:** it is pre-1.0, and minor versions bring breaking changes.
- **Not a webview.** Each platform gets real native views:
  - UIKit on iOS 15+.
  - Android views on API 26+.
  - AppKit on macOS 14+.
  - Win32 with Direct2D on Windows 10 1809+.
  - GTK 4.14 on Linux.
  - HTML/CSS on the web.
  - There is also a GPUI embedding backend and a ratatui TUI backend.
- **App code:** TSX running on QuickJS, or pure Rust.
  - Layout uses Taffy (flexbox/grid) plus Tailwind classes. It is not browser CSS.
  - Reactivity uses Solid-style signals.
- **Native extensions:** Rust "nshm" crates.
- **Built in:**
  - A capability sandbox declared in `nsh.json`.
  - Ed25519-signed packages.
  - An updater with zstd delta patches.
  - Deep links (Universal Links and App Links).
  - Notifications and push.
  - `open_auth_session`, which is not available on web, GPUI or TUI.
  - Keychain support was not found in the docs.

## What would be good
- **No WebKitGTK on Linux:** it uses GTK 4 native views. This removes spike (d)'s worry.
- **Small, low-memory apps:** NSH's own figures are a ≈10 MB Linux archive and ≈19 MB RAM for a Rust app.
- **Rust-native:** Typst and `yrs` could run natively in nshm crates. There would be no WASM layer on desktop or mobile.
- **One codebase that also targets the web**, unlike GPUI and Slint, and with a DOM output rather than a canvas.
- **Permissive licence:** Apache-2.0 is compatible with AGPL-3.0.

## Why it doesn't fit the core of Mycel

| Mycel needs | NSH today |
|---|---|
| The existing **Vue 3 + Tiptap/ProseMirror** UI | It can't be reused. In NSH's words, "DOM code and npm component libraries that depend on a browser do not carry over; screens are rewritten with NSH elements." Every screen would need to be rewritten in NSH TSX. |
| A collaborative **rich-text block editor**: marks, inline math, slash menu, IME, cross-block selection, remote cursors | **Partly solved; this corrects the first pass.** `RichEditor` (in `nsh/base`) is a native ProseMirror-style editor. It has ProseMirror JSON, Tiptap's extension API (`StarterKit`, `defineExtension`, `addProseMirrorPlugins`), node views, a bubble menu, IME composition events and a `contentLayer` for block handles. Our Vue/Tiptap code still has to be rewritten. Untested: custom nodes (`mathBlock`, `functionBlock`, `rawTypst`), a slash menu, and Yjs/`yrs` binding with remote cursors. |
| A web app with a DOM | The web target does render HTML/CSS. But it renders NSH elements, not Vue, so a second UI would still be needed. |
| The Typst SVG preview | **Works.** `<Image src="data:image/svg+xml;utf8,…">` renders Typst's SVG pages (resvg on native). |
| Stability for a long-lived product | It is at 0.x with breaking minor releases, a small ecosystem (which the project admits), and no per-platform maturity labels. |

**The only way to reuse the current UI** is NSH's `<WebView>`. That puts the whole app in a webview inside an NSH host, which is effectively Tauri with extra layers and loses NSH's main advantage.

## Spike (2026-11-30)
- **Location:** `.spikes/nshtest/`. It is git-excluded locally (not committed).
- **Setup:** NSH 0.7.2 with the `mixed` template.
- **Native module:** the nshm crate `nshtest-native` depends on `mycel-doc-model` and `mycel-world` by path. It exposes `Typst.render(docJson)`, which runs `to_typst` and `Engine::compile` and returns SVG data URLs.
- **UI:** a native `RichEditor` with `StarterKit`. On change it sends `editor.doc` to `Typst.render` and shows the pages in `<Image>`.
- **Result: it works.** It passed in the headless run (`nsh test`) and in the GTK window on Linux.
  - StarterKit's node and mark names match our model. `to_typst` accepted its JSON unchanged: headings, marks, bullet lists and quotes.
  - Typing in the editor re-renders the preview.
  - Timings (headless, small doc): serialize ≈0.1 ms, compile + SVG 1–6 ms warm, round trip from TSX 3–10 ms.
- **Cost:**
  - A cold Rust build is about 2.5 min for each step: the crate, then the headless runner or dev host.
  - `target/` reached 8.5 GB. Don't build in tmpfs `/tmp`: it hit the quota.
  - See "Build cost" below.
- **Gotchas:**
  - Install by reading `nsh.dev/install.sh` first. It downloads the release tarball and checks its sha256.
  - `Each` is a global, and its children receive accessors (`src()`).
  - `Window` takes no width/height props.
  - `blocking(...).await` returns `Result<_, JoinError>`.
- **Next spike** (if pursued):
  1. Our custom nodes as `defineExtension` + node views: math, function block, raw Typst.
  2. A slash menu.
  3. `yrs` sync with remote cursors.
  4. Android build.
  5. The web target with the same app.
  6. Large docs (5k blocks) for typing latency.

### Build cost (why it is slow)
- **What triggers it:** once an app has its own Rust crate (an nshm in `ext/`), NSH compiles the whole runtime from source and links it with that crate. A pure-TSX app uses the prebuilt runtime instead (`nsh package`: "no Rust needed").
- **A huge dependency tree:** about 1,170 crates.
  - **NSH's own crates:** `nsh_base` is ≈275 MB of rlib in debug, and `nsh_core` ≈125 MB. They hold every component: `RichEditor`, `DataTable`, `Editor`, `Terminal`, and so on.
  - **C code compiled by build scripts:**
    - QuickJS, including a JIT.
    - oniguruma, for syntax highlighting.
    - zstd and `ring`.
    - bindgen/clang for the bindings.
  - **The GPU stack** for `<Shader>`: wgpu, naga and ash.
  - **GTK 4, Pango and Cairo bindings,** ICU data, html5ever and rustls.
  - **Typst** from Mycel's crates.
- **The runtime is built three times.** `nsh_base` and `nsh_core` each appear three times in `deps/`, with different features, for three binaries:

  | Binary | Debug size | Purpose |
  |---|---|---|
  | `describe` | 255 MB | Generates `.d.ts` |
  | `test` | 559 MB | Headless runner |
  | `linux-host` | 659 MB | GTK dev host |

  Each binary links separately, and the links take a large share of the time.
- **Warm builds are fast:**
  - The second `nsh run` rebuilt the crate in 0.3 s. The host's first build took 1 min 20 s.
  - A TSX change hot-reloads with no Rust build at all.
  - The cost that keeps coming back is a Rust change in the nshm: recompile it, then relink the ~600 MB host. This is not measured yet; tens of seconds is expected, mostly linking.
- **Ways to cut it (untested):**
  - Use mold or `lld` as the linker.
  - Set `debug = "line-tables-only"` (or `0`) for dependencies.
  - Share one `CARGO_TARGET_DIR` across apps, so the runtime is built once. The build already uses sccache.
  - Keep the Rust boundary small and stable, as `Typst.render` is, and iterate in TSX.

## Migrating Mycel's apps later
Plausible, and the architecture already makes it cheaper than usual: the costly parts don't depend on the UI.
- **Carries over unchanged:**
  - The Rust core: `doc-model`, `typst-world`/`Engine`, the server, `yrs` and OIDC. The spike already ran the first two inside NSH.
  - The document format: both sides use Tiptap/ProseMirror JSON with the same node names.
  - The schema's shape: `defineExtension` mirrors Tiptap's extension API (`addProseMirrorPlugins`, `addGlobalAttributes`, keymaps, input rules).
- **Needs a rewrite:**
  - Vue components, layout and styling.
  - The DOM node views (`function-view.ts`, `source-view.ts`), which become NSH node views.
  - The slash menu UI.
  - Tauri plugin calls, which become NSH modules or nshm crates.
- **The biggest unknown is collaboration.** y-prosemirror stores the document in a `Y.XmlFragment` layout. An NSH binding, likely written in Rust with `yrs`, must write the identical structure, or native and web clients can't co-edit. Test this first.
- **Two migration paths:**
  1. **Gradual:** host the existing Vue app in NSH's `<WebView>`, then move screens to native one at a time, the editor last. This brings WebKitGTK back on Linux until the editor is native.
  2. **Per platform:** native NSH on desktop and mobile, with Vue in the browser. This means two UIs (the reason GPUI and Slint were rejected), unless NSH's web target is good enough to replace the Vue app.
- **Cheap things to do now to keep the option open:**
  - Keep logic out of Vue components. Put block commands, slash-menu items, serialization calls and sync glue in plain TS or Rust.
  - Treat the editor schema as data, shared with the Rust model.
  - Keep platform access behind interfaces, as `Engine` and `LocalStore` already are.
  - Prefer doing sync in Rust with `yrs` where practical.

## Where NSH could fit later
- **A native companion app:**
  - Tray quick-capture, using `nsh/desktop` tray and global shortcuts.
  - A mobile widget or share target.
  - A read-only page viewer with native Typst rendering in an nshm crate.

  These need only plain text input, sync via `yrs` in Rust, and get push and an updater for free. NSH is a stronger candidate than Slint for this because it uses true native views and has a web target.
- **Not as a Tauri fallback:** the fallback for a slow WebKitGTK stays Electron, because it keeps the same UI.

## Sources
- [nsh.dev](https://nsh.dev/) (home page)
- [Getting started](https://nsh.dev/docs/getting-started)
- [Platforms](https://nsh.dev/docs/platforms)
- [Comparison](https://nsh.dev/docs/comparison) (NSH's own marketing)
- [Sandbox and capabilities](https://nsh.dev/docs/sandbox-and-capabilities)
- [Releases](https://nsh.dev/releases) (v0.7.0 to v0.7.2)
- [GitHub: longbridge/nsh](https://github.com/longbridge/nsh)
- Not read: `/docs/architecture`, `/docs/web-view-and-video`, `/docs/app-updates`, `/docs/embedding`.
  Read `/docs/architecture` and `/docs/web-view-and-video` first if this is revisited.
