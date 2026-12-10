---
title: "Rendered blocks in dark: crops drawn in Rust without white paper"
author: Mikko
date: 2026-12-10
branch: port/nsh-workspace
id: l-6009b8df
scope: repo
status: active
src: agent
touches:
  - apps/desktop-nsh/ext/mycel-native/src/crops.rs
  - apps/desktop-nsh/src/editor/followLooks.ts
  - apps/desktop-nsh/ext/mycel-native/src/plugins.rs
---

## Decided
Block crops never reuse the preview's page PNGs (those keep their white paper, which showed as a white box under a math block in dark). `crops::editor_regions` draws every page a rect is on, from `found.pages` (SVG, resvg) or the engine's own document (typst-render with the fill cleared). Opaque is decided as main's `withoutWhitePaper` (apps/web/src/utils/pageSvg.ts): only plain `#ffffff` paper is dropped (`svg_paper` for SVG, `page_paper` for a laid-out page; they agree on real Engine output). A page with its own colour, or `fill: none`, is drawn as it is, in either theme (main's `data-opaque`). In dark the ink is recoloured in Rust as main's `--render-filter` (`invert(1) hue-rotate(180deg)`, `invert_ink`), so `dark` is a parameter of `editorRegions`, `layoutRegions` and `renderSnippet`, and `followLooks` re-runs on a theme change (`CompiledState.dark`).

## Tried and ruled out
NSH `Image`'s `tintColor`: it recolours to one flat colour, so coloured ink (a red term, a diagram) would lose its hues where main keeps them.

## Watch out
Main inverts coloured ink on a white page too (with the hue turned back); "has colour of its own" means the paper, not the figure. Crop pages are cached per engine and purpose by (page hash, width, dark), as pages.rs does, so typing doesn't re-encode them.
nsh 0.9.0 builds the app crate from a copied manifest under `.nsh/rust-describe/app-crates/mycel-native/`, so `$CARGO_MANIFEST_DIR` there is not ext/mycel-native: `include_dir!("$CARGO_MANIFEST_DIR/../../../../core/plugins")` in plugins.rs fails ("is not a directory"), and build.rs's font store path moves too. Fix those paths as part of the 0.9 upgrade.
