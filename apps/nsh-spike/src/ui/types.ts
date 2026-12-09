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
export const isHeading = (entry: MenuEntry): entry is MenuHeadingEntry => "heading" in entry
