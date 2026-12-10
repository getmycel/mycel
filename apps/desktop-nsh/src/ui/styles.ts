// The `ui` layer's shared looks: one popup surface, one menu row, one focus
// ring, one size scale. Only `src/ui/` reads this file; features take
// components, never these strings.
import { PRESS, PRESS_ICON, WASH } from "./motion"

/** Control sizes (DESIGN.md, "Size scale"): sm 24pt in strips, md 32pt in bars and dialogs. */
export type Size = "sm" | "md"

/** The keyboard's focus ring, outside the control. */
export const FOCUS = "focus-visible:ring-2 focus-visible:ring-ring"

/** A button's frame per size: height, padding, gap and radius together. */
export const BUTTON_FRAME: Record<Size, string> = {
  sm: "h-6 gap-1 rounded-(--radius-sm) px-2",
  md: "h-8 gap-2 rounded-(--radius) px-3",
}

/** An icon button is a square of the control height. */
export const ICON_BUTTON_FRAME: Record<Size, string> = {
  sm: "size-6 rounded-(--radius-sm)",
  md: "size-8 rounded-(--radius)",
}

/** A button's label per size. */
export const LABEL_SIZE: Record<Size, string> = { sm: "text-xs", md: "text-sm" }

/** The button variants (DESIGN.md, "Buttons"). */
export type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger"

/** Each variant's surface: rest, hover, pressed, selected and disabled from its tokens. */
export const VARIANT_SURFACE: Record<Variant, string> = {
  primary: "bg-primary hover:bg-primary/90 active:bg-primary/80 disabled:bg-primary",
  secondary:
    "border border-border bg-card hover:bg-foreground/5 active:bg-foreground/10 selected:bg-foreground/10 disabled:bg-card",
  outline:
    "border border-border bg-transparent hover:bg-foreground/5 active:bg-foreground/10 selected:bg-foreground/10 disabled:bg-transparent",
  ghost:
    "bg-transparent hover:bg-foreground/6 active:bg-foreground/12 selected:bg-foreground/10 disabled:bg-transparent",
  danger: "bg-destructive hover:bg-destructive/90 active:bg-destructive/80 disabled:bg-destructive",
}

/** Each variant's label color. */
export const VARIANT_TEXT: Record<Variant, string> = {
  primary: "text-primary-foreground",
  secondary: "text-foreground",
  outline: "text-foreground",
  ghost: "text-foreground",
  danger: "text-destructive-foreground",
}

/** The token an icon in each variant is tinted with. */
export const VARIANT_ICON: Record<Variant, IconTone> = {
  primary: "primary-foreground",
  secondary: "foreground",
  outline: "foreground",
  ghost: "muted-foreground",
  danger: "destructive-foreground",
}

/** The tokens an icon may take its color from. */
export type IconTone =
  | "foreground"
  | "muted-foreground"
  | "primary"
  | "primary-foreground"
  | "destructive"
  | "destructive-foreground"
  | "warn"
  | "disk"

/** Everything a button shares: centered row, press and wash motion, focus, disabled. */
export const BUTTON_BASE = `flex-row items-center justify-center ${PRESS} ${FOCUS} disabled:opacity-50`
export const ICON_BUTTON_BASE = `items-center justify-center ${PRESS_ICON} ${FOCUS} disabled:opacity-50`

/** The one popup surface: menus, context menus and their submenus. */
export const POPUP = "min-w-56 rounded-(--radius-lg) border border-border bg-popover p-1 shadow-lg"

/** A menu row: hover and the keyboard's focus share one wash. */
export const MENU_ITEM = `h-7 flex-row items-center gap-2 rounded-(--radius-sm) px-2 ${WASH} hover:bg-accent focus:bg-accent active:bg-foreground/10 disabled:opacity-50 data-destructive:hover:bg-destructive/10 data-destructive:focus:bg-destructive/10`

/** A menu row's label, shortcut and separator. */
export const MENU_LABEL = "flex-1 text-sm text-popover-foreground group-data-destructive:text-destructive"
export const MENU_SHORTCUT = "text-xs text-muted-foreground"
export const MENU_SEPARATOR = "mx-1 my-1 h-px bg-border"
/** A group's heading in a menu. */
export const MENU_HEADING = "px-2 pb-0.5 pt-1.5 text-xs font-medium text-muted-foreground"

/** The tooltip bubble. */
export const TOOLTIP = "flex-row items-center gap-2 rounded-(--radius-sm) bg-foreground px-2 py-1 shadow-md"

/**
 * The keyboard's ring drawn by the app, for a control the keys act on while
 * the focus stays elsewhere (a bubble's buttons after Alt+F10 in the editor).
 */
export const MARKED = "ring-2 ring-ring"
