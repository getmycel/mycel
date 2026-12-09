---
title: "Desktop memory blow-up on resize comes from the AppImage's bundled WebKit, not our code"
author: Mikko
date: 2026-12-09
branch: main
cost: { minutes: 11, tokens: 59016 }
id: l-894909bf
scope: repo
status: active
src: agent
touches:
  - apps/desktop-mobile/src-tauri/src/lib.rs
  - ".github/workflows/desktop-release.yml"
---

## Decided
- The fix direction is shipping Linux through Flatpak (GNOME runtime), whose WebKitGTK is current and kept updated by the runtime, with the matching NVIDIA GL extension.

## Tried and ruled out
- App-side changes: holding preview pages at a fixed width during a resize made dragging slower and saved nothing. The page code isn't the cause.
- Building the AppImage on a newer Ubuntu would bundle a newer WebKit but raises the glibc floor and drops older distros.

## Watch out
- Measured 2026-12-09, same drag of the editor/preview divider on NVIDIA (driver 620.85.02), Wayland, KDE. Peak web process memory and VRAM rise:
  - AppImage, bundled WebKitGTK 2.52.6 from Ubuntu 24.04: 7.5 GB and +5.6 GB VRAM, with 1–2.6 GiB/s of GPU upload.
  - The same AppImage with WEBKIT_DISABLE_DMABUF_RENDERER=1: 0.96 GB and no VRAM rise.
  - System WebKitGTK 2.54.4 (Arch): 0.91 GB and +0.5 GB.
  - The AppImage's binary inside the GNOME 51 Flatpak runtime (WebKitGTK 2.54.3): 0.83 GB and +1.1 GB.
- Still unknown whether the cause is WebKit 2.52 itself or the bundled libraries meeting the host's NVIDIA drivers. Both go away under Flatpak.
- Dev builds run the system WebKit, so they won't reproduce what AppImage users see.

In the code: the AppImage is built by `.github/workflows/desktop-release.yml` on ubuntu-24.04 (linuxdeploy copies that host's libwebkit2gtk-4.1). The Flatpak test was `flatpak run --filesystem=home --socket=wayland --device=dri --share=ipc --command=<mycel-app> org.gnome.Platform//51`.
