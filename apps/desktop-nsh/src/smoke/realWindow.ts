// Whether the tests run in a real window (`nsh test --target linux`, ...) or
// headless (`nsh test`), known before the file declares its tests, so that a
// file of real-window tests reports them skipped in the headless suite.
//
// `nsh/test` says it through what `open` accepts: `reservedRegions` is honored
// headless only, and with `--target` the open rejects at once with
// ERR_NSH_TEST_UNSUPPORTED, before any window is made. Headless, the probe is
// a one-view app (`Probe.tsx`), opened and closed in a moment.
import { open } from "nsh/test"

/**
 * Whether this run drives real windows. `probe` is the path of `Probe.tsx`
 * relative to the calling test file (`open` resolves entries from there).
 */
export async function realWindow(probe: string): Promise<boolean> {
  try {
    const app = await open(probe, { reservedRegions: [] })
    app.dispose()
    return false
  } catch (error) {
    if ((error as { code?: string }).code === "ERR_NSH_TEST_UNSUPPORTED") return true
    throw error
  }
}
