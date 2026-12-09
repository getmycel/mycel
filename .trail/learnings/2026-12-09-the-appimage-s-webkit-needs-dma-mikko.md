---
title: "The AppImage's WebKit needs DMA-BUF fully off on NVIDIA; the shared-memory-only switch doesn't fix the memory"
author: Mikko
date: 2026-12-09
branch: fix/appimage-dmabuf
cost: { minutes: 8, tokens: 48331 }
id: l-a049babd
scope: repo
status: active
src: agent
touches:
  - apps/desktop-mobile/src-tauri/src/webkit.rs
  - apps/desktop-mobile/src-tauri/src/lib.rs
  - README.md
---

## Decided
- On NVIDIA, the AppImage sets WEBKIT_DISABLE_DMABUF_RENDERER=1, even though WebKit then turns off accelerated compositing as well. That costs some smoothness, but it's the only switch that fixed the memory.

## Tried and ruled out
- WEBKIT_DMABUF_RENDERER_FORCE_SHM=1, the narrower switch that keeps compositing and drops only the hardware DMA-BUF buffers. The same divider drag still peaked at 4.0–4.9 GB and filled the 8 GB of VRAM, so the blow-up is in 2.52's GPU compositing, not only in the buffer transport.

## Watch out
- With WEBKIT_DISABLE_DMABUF_RENDERER set, WebKitGTK 2.48–2.52 crashes the web process on document.startViewTransition() (WebKit bug 324730). Don't use view transitions in the app while the AppImage ships this WebKit.
- WebKit reads the value with g_strcmp0(value, "0"), so WEBKIT_DISABLE_DMABUF_RENDERER=0 does keep DMA-BUF on.

In the code: apps/desktop-mobile/src-tauri/src/webkit.rs. WebKit source: Source/WebKit/UIProcess/gtk/AcceleratedBackingStore.cpp, rendererBufferTransportMode().
