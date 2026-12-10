// The colour theme: one theme, or "Match system" (a light and a dark pick,
// the system's appearance choosing between them), remembered on the device in
// NSH's storage under the web app's key and format (`mycel:theme`), and
// applied with `setTheme`. One state for the whole app: `startTheme()` runs
// once at launch; Settings reads `themeChoice` and calls `chooseTheme`.
//
// Until the stored choice has loaded, the theme the app was built with shows:
// Mycel's light and dark, following the system, which is the default choice.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { Storage, colorScheme, setColorScheme, setTheme } from "nsh"
import { computed, shallowRef } from "nsh-vue"
import { DEFAULT_DARK, DEFAULT_LIGHT, THEMES, nshTheme, themeById, type Theme } from "./themes"

export const THEME_KEY = "mycel:theme"

export interface ThemeChoice {
  /** `"system"`: the light or dark pick by the system's appearance; otherwise one theme's id. */
  mode: string
  /** Used while `mode` is `"system"`: a light theme's id. */
  light: string
  /** Used while `mode` is `"system"`: a dark theme's id. */
  dark: string
  /** How much the preview's white pages dim under a dark theme, in percent (0 is off). */
  previewDim: number
}

/** The most a preview page can be dimmed, in percent: past this, black text loses too much contrast. */
export const MAX_PREVIEW_DIM = 50

export const DEFAULT_CHOICE: ThemeChoice = { mode: "system", light: DEFAULT_LIGHT, dark: DEFAULT_DARK, previewDim: 0 }

/**
 * A stored choice (the web app's `parseChoice`), with anything unknown (a
 * removed theme, one of the wrong scheme, bad JSON) put back to the defaults.
 */
export function parseChoice(raw: string | null): ThemeChoice {
  let value: Record<string, unknown> = {}
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (parsed && typeof parsed === "object") value = parsed as Record<string, unknown>
  } catch {
    // Unreadable: the defaults.
  }
  const find = (id: unknown) => (typeof id === "string" ? themeById(id) : undefined)
  const dim = value.previewDim
  return {
    mode: value.mode === "system" || find(value.mode) ? (value.mode as string) : "system",
    light: find(value.light)?.scheme === "light" ? (value.light as string) : DEFAULT_LIGHT,
    dark: find(value.dark)?.scheme === "dark" ? (value.dark as string) : DEFAULT_DARK,
    previewDim:
      typeof dim === "number" && Number.isFinite(dim) ? Math.round(Math.min(MAX_PREVIEW_DIM, Math.max(0, dim))) : 0,
  }
}

/** A theme that `parseChoice` vouched for, or the default of its scheme. */
const pick = (id: string, scheme: "light" | "dark"): Theme =>
  themeById(id) ?? (themeById(scheme === "dark" ? DEFAULT_DARK : DEFAULT_LIGHT) as Theme)

const choice = shallowRef<ThemeChoice>(DEFAULT_CHOICE)

/** The choice in effect (read-only: change it with `chooseTheme`). */
export const themeChoice = computed(() => choice.value)

/** The theme on screen now. */
export const currentTheme = computed<Theme>(() => {
  const { mode, light, dark } = choice.value
  if (mode !== "system") return pick(mode, "light")
  return colorScheme() === "dark" ? pick(dark, "dark") : pick(light, "light")
})

/** Every theme, for Settings' list. */
export { THEMES }

/** Shows `next` on screen: its colours, and the appearance it is drawn in. */
function apply(next: ThemeChoice) {
  if (next.mode === "system") {
    setTheme(nshTheme(pick(next.light, "light"), pick(next.dark, "dark")))
    setColorScheme("system")
    return
  }
  const theme = pick(next.mode, "light")
  setTheme(nshTheme(theme, theme))
  setColorScheme(theme.scheme)
}

let started: Promise<void> | null = null

/** Loads the stored choice and applies it. Once per launch; later calls wait for the first. */
export function startTheme(): Promise<void> {
  started ??= (async () => {
    let raw: string | null = null
    try {
      raw = await Storage.getItem(THEME_KEY)
    } catch {
      // No storage (a host that grants none): the defaults, not remembered.
    }
    const loaded = parseChoice(raw)
    choice.value = loaded
    apply(loaded)
  })()
  return started
}

/**
 * Changes the choice (`{ mode: "catppuccin-mocha" }`, `{ mode: "system",
 * dark: "catppuccin-frappe" }`): shown at once, then remembered. An id that
 * names no theme, or a light pick that is dark, is put back to its default.
 * Rejects when the device refuses to store it; the theme still shows.
 */
export async function chooseTheme(next: Partial<ThemeChoice>): Promise<void> {
  const merged = parseChoice(JSON.stringify({ ...choice.value, ...next }))
  choice.value = merged
  apply(merged)
  await Storage.setItem(THEME_KEY, JSON.stringify(merged))
}
