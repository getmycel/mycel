// What Settings shows of the themes: the options of its lists, from the theme
// files (`themes.ts`), as plain data so a test can read them.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { THEMES, themeById, type Theme } from "../shell/themes"
import type { RadioOption, SelectOption } from "../ui/types"

/** How a theme is named in a list of every family: "Mycel Light", "Catppuccin Mocha". */
export const themeName = (theme: Theme): string => `${theme.family} ${theme.label}`

/** A theme's colours as a strip: the page, the surface, the accent, the text. */
export const swatchOf = (theme: Theme): string[] => [theme.colors.bg, theme.colors.surface, theme.colors.accent, theme.colors.text]

/** The themes by family, in `THEMES` order. */
export function families(): { name: string; themes: Theme[] }[] {
  const groups = new Map<string, Theme[]>()
  for (const theme of THEMES) groups.set(theme.family, [...(groups.get(theme.family) ?? []), theme])
  return [...groups].map(([name, themes]) => ({ name, themes }))
}

/** One family's themes as radio options (`value` is the theme's id). */
export const themeOptions = (themes: readonly Theme[]): RadioOption[] =>
  themes.map((theme) => ({ value: theme.id, label: theme.label, swatch: swatchOf(theme) }))

/** The "Match system" option: the two themes it would show now, side by side. */
export function systemOption(light: string, dark: string): RadioOption {
  const swatch = [themeById(light), themeById(dark)].flatMap((theme) => (theme ? [theme.colors.bg, theme.colors.accent] : []))
  return { value: "system", label: "Match system", detail: "Light or dark as your system is", swatch }
}

/** The light or the dark themes for a pick's list. */
export const schemeOptions = (scheme: "light" | "dark"): SelectOption[] =>
  THEMES.filter((theme) => theme.scheme === scheme).map((theme) => ({ value: theme.id, title: themeName(theme) }))

/** The reading beside the preview-dim slider. */
export const dimReading = (percent: number): string => (percent ? `${percent}%` : "Off")
