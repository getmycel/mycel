// The data types `ui` components take: options of a segmented control and the
// entries of a menu. Plain data, so a feature builds them from its state and a
// menu shows them the same way everywhere.

/** One option of a `Segmented` control. */
export interface SegmentedOption {
  value: string
  label: string
  /** What the option shows, when its label is short. */
  tooltip?: string
  /** Its keyboard shortcut (`"mod+alt+s"`), shown in the tooltip. */
  shortcut?: string
}

/** A line between groups of a menu's entries. */
export interface MenuSeparatorEntry {
  separator: true
}

/** A command of a menu (`ActionMenu`, `ContextMenu`, `popupMenu`). */
export interface MenuCommandEntry {
  /** What `select` reports. */
  id: string
  label: string
  /** Its keyboard shortcut (`"mod+s"`), shown at the end of the row. */
  shortcut?: string
  /** Shown dimmed: it can't act now. */
  disabled?: boolean
  /** A destructive command (Delete): set apart in the danger color. */
  danger?: boolean
  /** A checkable entry: checked or not. */
  checked?: boolean
  /** Its entries make it a submenu, which opens beside it. One level deep. */
  submenu?: readonly (MenuCommandEntry | MenuSeparatorEntry | MenuHeadingEntry)[]
}

/** A label over a group of entries (Workspaces, On this device): not a command. */
export interface MenuHeadingEntry {
  heading: string
}

export type MenuEntry = MenuCommandEntry | MenuSeparatorEntry | MenuHeadingEntry

export const isSeparator = (entry: MenuEntry): entry is MenuSeparatorEntry => "separator" in entry

/** One option of a `Select`. */
export interface SelectOption {
  value: string
  title: string
  disabled?: boolean
}

/** One tab of `Tabs`. */
export interface TabOption {
  value: string
  label: string
}

/** One row of a `CommandMenu`: a command or a page. */
export interface CommandMenuItem {
  id: string
  label: string
  /** A section header over adjacent items of one group ("Pages"). */
  group?: string
  /** Muted text after the label (a page's folders). */
  detail?: string
  /** The command's keystroke as `keymap` writes it (`"mod+s"`); the row shows it as the platform does. */
  shortcut?: string
  disabled?: boolean
}

/** One option of a `RadioList`. */
export interface RadioOption {
  value: string
  label: string
  /** An explanation under the label. */
  detail?: string
  /** Colours to show as a strip instead of the radio mark (a theme's): data, drawn as given. */
  swatch?: readonly string[]
  /** A picture to show above the label as a thumbnail (`src` is a URL or `data:` URL; none yet shows the name's first letter). */
  thumbnail?: { src: string | null }
}
export const isHeading = (entry: MenuEntry): entry is MenuHeadingEntry => "heading" in entry
