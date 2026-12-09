// Mycel's colour themes, the repo's `themes/*.json` (the web app's
// `theme-files.ts`, read the same way), and how one becomes NSH's theme: each
// Mycel colour mapped onto the shadcn token names NSH's classes and `nsh/base`
// read (`nshColors`). Pure: `theme.ts` applies and remembers the choice.
//
// The files are bundled: a new theme file needs its import below.
import catppuccinFrappe from "../../../../themes/catppuccin/frappe.json"
import catppuccinLatte from "../../../../themes/catppuccin/latte.json"
import catppuccinMacchiato from "../../../../themes/catppuccin/macchiato.json"
import catppuccinMocha from "../../../../themes/catppuccin/mocha.json"
import mycelDark from "../../../../themes/mycel/dark.json"
import mycelLight from "../../../../themes/mycel/light.json"

/** Every colour a theme file sets (`themes/theme.schema.json`). */
export const THEME_COLORS = [
  "bg",
  "surface",
  "text",
  "muted",
  "border",
  "accent",
  "on-accent",
  "danger",
  "warn",
  "disk",
  "code",
  "syntax-func",
  "syntax-key",
  "syntax-str",
  "syntax-num",
  "syntax-comment",
  "syntax-punct",
  "syntax-op",
  "syntax-ref",
  "syntax-var",
] as const

export type ThemeColor = (typeof THEME_COLORS)[number]
export type Scheme = "light" | "dark"

export interface Theme {
  /** From the file's path: `catppuccin-latte`, `mycel-light`. */
  id: string
  label: string
  /** The group it is listed under: the folder's name, or the file's `family`. */
  family: string
  scheme: Scheme
  /** Its place in the family (lower first); then by label. */
  order: number
  colors: Record<ThemeColor, string>
}

const HEX = /^#[0-9a-f]{6}$/i
const titleCase = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

/**
 * Reads one theme file; `path` ends in `themes/<name>.json` or
 * `themes/<family>/<name>.json`. Throws when it isn't a theme: a missing
 * colour, one that isn't `#rrggbb`, a scheme other than light or dark.
 */
export function parseThemeFile(path: string, data: unknown): Theme {
  const match = /themes\/(?:([a-z0-9-]+)\/)?([a-z0-9-]+)\.json$/.exec(path)
  if (!match) throw new Error(`${path}: not themes/<name>.json or themes/<family>/<name>.json`)
  const [, folder, name] = match
  if (!data || typeof data !== "object") throw new Error(`${path}: not a JSON object`)
  const file = data as Record<string, unknown>
  if (file.scheme !== "light" && file.scheme !== "dark") throw new Error(`${path}: scheme must be "light" or "dark"`)
  const given = (file.colors ?? {}) as Record<string, unknown>
  const colors = {} as Record<ThemeColor, string>
  for (const color of THEME_COLORS) {
    const value = given[color]
    if (typeof value !== "string" || !HEX.test(value)) throw new Error(`${path}: colors.${color} must be "#rrggbb"`)
    colors[color] = value.toLowerCase()
  }
  return {
    id: folder ? `${folder}-${name}` : (name ?? ""),
    label: typeof file.name === "string" ? file.name : titleCase(name ?? ""),
    family: typeof file.family === "string" ? file.family : folder ? titleCase(folder) : "Other",
    scheme: file.scheme,
    order: typeof file.order === "number" ? file.order : 0,
    colors,
  }
}

/** The bundled files by their repo path. */
const FILES: Record<string, unknown> = {
  "themes/mycel/light.json": mycelLight,
  "themes/mycel/dark.json": mycelDark,
  "themes/catppuccin/latte.json": catppuccinLatte,
  "themes/catppuccin/frappe.json": catppuccinFrappe,
  "themes/catppuccin/macchiato.json": catppuccinMacchiato,
  "themes/catppuccin/mocha.json": catppuccinMocha,
}

/** Every theme, in Settings order: Mycel first, then the families by name, each by `order` then label. */
export const THEMES: readonly Theme[] = Object.entries(FILES)
  .map(([path, data]) => parseThemeFile(path, data))
  .sort((a, b) => {
    const rank = (t: Theme) => (t.family === "Mycel" ? "" : t.family)
    return rank(a).localeCompare(rank(b)) || a.order - b.order || a.label.localeCompare(b.label)
  })

export const DEFAULT_LIGHT = "mycel-light"
export const DEFAULT_DARK = "mycel-dark"

export function themeById(id: string): Theme | undefined {
  return THEMES.find((theme) => theme.id === id)
}

/**
 * The theme's colours as NSH's tokens (`nsh.json` `"theme"`'s `light` or
 * `dark`): every role, since `setTheme` replaces the theme whole.
 *
 * Mycel's palette is smaller than shadcn's, so some roles share a colour
 * (`card`, `popover` and `secondary` are the surface) and two are mixed: `muted`
 * (a quiet fill: 6% of the text over the canvas) and `accent` (hovered and
 * selected rows: the accent over the surface).
 */
export function nshColors(theme: Theme): Record<string, string> {
  const c = theme.colors
  const tint = `color-mix(in oklab, ${c.accent} ${theme.scheme === "dark" ? 16 : 12}%, ${c.surface})`
  return {
    background: c.bg,
    foreground: c.text,
    card: c.surface,
    "card-foreground": c.text,
    popover: c.surface,
    "popover-foreground": c.text,
    primary: c.accent,
    "primary-foreground": c["on-accent"],
    secondary: c.surface,
    "secondary-foreground": c.text,
    muted: `color-mix(in oklab, ${c.text} 6%, ${c.bg})`,
    "muted-foreground": c.muted,
    accent: tint,
    "accent-foreground": c.text,
    destructive: c.danger,
    "destructive-foreground": c["on-accent"],
    border: c.border,
    input: c.border,
    ring: c.accent,
    sidebar: c.bg,
    "sidebar-foreground": c.text,
    "sidebar-primary": c.accent,
    "sidebar-primary-foreground": c["on-accent"],
    "sidebar-accent": tint,
    "sidebar-accent-foreground": c.text,
    "sidebar-border": c.border,
    "sidebar-ring": c.accent,
    warn: c.warn,
    disk: c.disk,
    code: c.code,
    "syntax-func": c["syntax-func"],
    "syntax-key": c["syntax-key"],
    "syntax-str": c["syntax-str"],
    "syntax-num": c["syntax-num"],
    "syntax-comment": c["syntax-comment"],
    "syntax-punct": c["syntax-punct"],
    "syntax-op": c["syntax-op"],
    "syntax-ref": c["syntax-ref"],
    "syntax-var": c["syntax-var"],
  }
}

/** The tokens every theme shares: the radius scale (DESIGN.md, "Radius"). */
export const SHARED_TOKENS: Record<string, string> = {
  "radius-sm": "0.25rem",
  radius: "0.375rem",
  "radius-lg": "0.5rem",
}

/** NSH's theme for a light and a dark theme: the system's appearance picks between them. */
export function nshTheme(light: Theme, dark: Theme) {
  return { cssVars: { theme: { ...SHARED_TOKENS }, light: nshColors(light), dark: nshColors(dark) } }
}
