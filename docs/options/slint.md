# Option: Slint for desktop and mobile

- **Status:** evaluated, **not adopted** for the main app (2026-11-29)
- **Decision:** keep Tauri 2 + Vue 3 + Tiptap (see `../PLAN.md`). Revisit if Slint ships rich-text
  editing and first-class web support.
- **Evidence:** documentation and release notes only. No prototype was built.

## Slint's status (as of v1.17, June 2026)
- **Releases:**
  - 1.17 (June 2026) added drag and drop, system tray, tooltips and C++ on Android.
  - 1.16 (April 2026) added keyboard shortcuts, Markdown-styled text (display) and multi-touch gestures.
  - 1.15 (February 2026) added safe-area and virtual-keyboard handling on Android and iOS.
- **Android:** stable since 1.5.
- **iOS:** tech preview since 1.12 (June 2025), improving since. No "fully supported" announcement found.
- **Licence:** GPLv3, OR royalty-free (requires a "made with Slint" credit), OR commercial.
  GPLv3 is compatible with Mycel's AGPL-3.0.

## What would be good
- **All Rust:** it calls the Typst compiler and `yrs` directly, with no WASM layer and no bridge between Rust and JavaScript.
- **Small, fast, native apps:** no WebKitGTK, so spike (d)'s Linux worry disappears on desktop.
- **Tooling:** a declarative `.slint` language with live preview.

## Why it doesn't fit the core of Mycel

| Mycel needs | Slint today |
|---|---|
| A collaborative **rich-text block editor**: marks, links, inline math, slash menu, IME/CJK input, cross-block selection, remote cursors | `TextEdit` is plain text. `StyledText` only *displays* formatting. An `experimental-rich-text` feature flag exists in the source, but editing support is unconfirmed. The editor would have to be built from scratch. |
| A **real web app**: share links, publish to web, browser find and selection, search indexing | The WASM build renders to a single canvas, not a DOM page. Older docs call web support "demo purposes". A separate Vue web app would still be needed, which means **two UIs**. |
| Accessibility | Partial: keyboard navigation exists, and the docs say more work is needed. |
| Tier-3 TypeScript plugins | Could not run. Tier 1/2 Typst-package plugins would still work. |
| iOS | Maturing. |

These are the same reasons GPUI was rejected (see `README.md`).

## Where Slint could fit later
- **A native companion app:** tray quick-capture (1.17 has system tray), a mobile widget, or a kiosk/wall dashboard. These use plain text input, sync via `yrs`, and render with native Typst.
- **A read-only "preview-only mode" viewer**, with native Typst page rendering in a Slint window.
- **Optional spike (1–2 days, not scheduled):** a Slint window with native Typst preview pages beside a plain `TextEdit`, to test the companion-app idea.

## Sources
- [Slint 1.17 released](https://slint.dev/blog/slint-1.17-released)
- [Slint 1.16 released](https://slint.dev/blog/slint-1.16-released)
- [Slint 1.15 released](https://slint.dev/blog/slint-1.15-released)
- [Slint 1.12 released (iOS tech preview)](https://slint.dev/blog/slint-1.12-released)
- [NLnet: Slint iOS project](https://nlnet.nl/project/SlintiOS/)
- [Slint TextEdit docs](https://docs.slint.dev/latest/docs/slint/reference/std-widgets/views/textedit/)
- [Slint StyledText docs](https://docs.slint.dev/latest/docs/slint/reference/elements/styledtext/)
- [i-slint-core styled_text.rs (experimental rich text)](https://docs.rs/crate/i-slint-core/latest/source/styled_text.rs)
- [Slint LICENSE.md](https://raw.githubusercontent.com/slint-ui/slint/HEAD/LICENSE.md)
- [Slint Royalty-free Desktop, Mobile, and Web license](https://unpkg.com/slint-ui@1.12.0/LICENSES/LicenseRef-Slint-Royalty-free-2.0.md)
- [Slint FAQ (GPL linking)](https://github.com/ferrous-systems/slint/blob/master/FAQ.md)
- [Slint 1.3.1 README (web "demo purposes")](https://cdn.jsdelivr.net/gh/slint-ui/slint@1.3.1/README.md)
