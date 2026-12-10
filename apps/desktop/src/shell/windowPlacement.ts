// Works around nsh 0.9's Linux host reopening a maximized window with its
// content left at the default size.
//
// `restoreBounds` keeps a maximized window's placement with its maximized
// size. On the next launch the host takes the content as already laid out at
// that size, but the core laid it out at `defaultSize`; maximizing then gives
// the window exactly the kept size, the host sees no change, and the content
// stays 1280 × 800 in a maximized window. Keeping the default size under a
// maximized or full-screen placement makes the maximize a real resize. The
// window still reopens maximized; un-maximizing gives the default size.
// Reported upstream: https://github.com/longbridge/nsh/issues/5532 (drop this
// once a fixed nsh is pinned).
import { Storage } from "nsh"

interface Size {
  width: number
  height: number
}

interface Placement {
  mode?: string
  bounds?: { origin?: { x: number; y: number }; size?: Size }
}

/** The storage key `restoreBounds` keeps window `id`'s placement under. */
export const placementKey = (id: string) => `nsh.window:${id}`

/** `raw` (a kept placement) with `size` in place of a maximized or full-screen window's size; `null` when nothing needs changing. */
export function fixedPlacement(raw: string | null, size: Size): string | null {
  if (raw === null) return null
  let placement: Placement
  try {
    placement = JSON.parse(raw) as Placement
  } catch {
    return null
  }
  const kept = placement.bounds?.size
  if (placement.mode === "normal" || placement.mode === undefined || !placement.bounds || !kept) return null
  if (kept.width === size.width && kept.height === size.height) return null
  return JSON.stringify({ ...placement, bounds: { ...placement.bounds, size: { width: size.width, height: size.height } } })
}

/** Rewrites window `id`'s kept placement before it opens (see the header). Never throws. */
export async function fixKeptPlacement(id: string, size: Size): Promise<void> {
  try {
    const fixed = fixedPlacement(await Storage.getItem(placementKey(id)), size)
    if (fixed !== null) await Storage.setItem(placementKey(id), fixed)
  } catch (error) {
    console.warn("couldn't check the kept window placement:", error)
  }
}
