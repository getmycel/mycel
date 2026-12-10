// The shortcut lists of the Keyboard shortcuts dialog, from main's
// `ShortcutsDialog.vue`: the editor's own keys written out, and the app's
// from the command registry's shortcuts, so one place says each key.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { keymap } from "nsh"
import { COMMANDS, type CommandId, type CommandSpec } from "../shell/commands"

export interface Shortcut {
  /** The keys, one chip each ("Ctrl", "B"). */
  keys: string[]
  action: string
}

export interface ShortcutGroup {
  title: string
  items: Shortcut[]
}

/** The command's shortcut as one chip (`Ctrl+Alt+B`, `⌘⌥B`). */
function chip(id: CommandId): string[] {
  const keys: string | undefined = (COMMANDS[id] as CommandSpec).keys
  return [keys ? keymap.label(keys) : ""]
}

/**
 * Every group of the dialog. `mac` writes ⌘ and ⌥; `desktop` adds the file
 * and menu-bar groups (main's `Files (desktop)` and `Menu bar (desktop)`).
 * The menu bar can't be hidden on macOS, so its group isn't there.
 */
export function shortcutGroups(mac: boolean, desktop: boolean): ShortcutGroup[] {
  const mod = mac ? "⌘" : "Ctrl"
  const alt = mac ? "⌥" : "Alt"
  const groups: ShortcutGroup[] = [
    {
      title: "Formatting",
      items: [
        { keys: [mod, "B"], action: "Bold" },
        { keys: [mod, "I"], action: "Emphasis (italic)" },
        { keys: [mod, "U"], action: "Underline" },
        { keys: [mod, "Shift", "X"], action: "Strikethrough" },
        { keys: [mod, "E"], action: "Inline code" },
        { keys: [mod, "K"], action: "Add or edit a link" },
        { keys: ["Alt", "F10"], action: "Move to the formatting toolbar (Esc goes back)" },
      ],
    },
    {
      title: "Blocks",
      items: [
        { keys: [mod, alt, "1–6"], action: "Heading level 1–6" },
        { keys: [mod, "Shift", "7"], action: "Numbered list" },
        { keys: [mod, "Shift", "8"], action: "Bulleted list" },
        { keys: [mod, "Shift", "9"], action: "Task list" },
        { keys: [mod, "Shift", "B"], action: "Quote" },
        { keys: [mod, alt, "C"], action: "Code block" },
        { keys: ["Tab"], action: "Indent a list item (Shift+Tab outdents)" },
        { keys: ["Shift", "Enter"], action: "Line break inside a paragraph" },
      ],
    },
    {
      title: "Editing",
      items: [
        { keys: ["#"], action: "Insert a block (in an empty line; / works too)" },
        { keys: ["@"], action: "Insert a reference or citation" },
        { keys: ["[["], action: "Link to another page" },
        { keys: ["Enter"], action: "In an open menu, choose (Tab too); on selected math or Typst code, edit it" },
        { keys: [mod, "Enter"], action: "Finish editing math or Typst code (Enter for inline)" },
        { keys: [mod, "Z"], action: "Undo" },
        { keys: [mod, "Shift", "Z"], action: `Redo (or ${mod}+Y)` },
        { keys: [mod, "V"], action: "Paste; Typst source becomes blocks" },
        { keys: [mod, "Shift", "V"], action: "Paste as plain text" },
      ],
    },
    {
      title: "Typing like Typst",
      items: [
        { keys: ["=", "Space"], action: "Heading (== for level 2, up to 6)" },
        { keys: ["-", "Space"], action: "Bulleted list" },
        { keys: ["+", "Space"], action: "Numbered list" },
        { keys: ["[ ]", "Space"], action: "Task list" },
        { keys: ["*text*"], action: "Bold" },
        { keys: ["_text_"], action: "Emphasis" },
        { keys: ["$x$"], action: "Inline math" },
        { keys: ["$$", "Space"], action: "Display math" },
        { keys: ['#image("a.png")', "Enter"], action: "Typst code becomes a block when you leave the line" },
      ],
    },
    {
      title: "App",
      items: [
        { keys: chip("command-palette"), action: "Find a command or page" },
        { keys: chip("toggle-sidebar"), action: "Show or hide the sidebar" },
        { keys: chip("toggle-split"), action: "Split the editor; again focuses the other pane" },
        { keys: chip("show-caret"), action: "Show the caret's place in the preview" },
        { keys: chip("toggle-source"), action: "Edit the page as Typst source, or as blocks again" },
        { keys: [mod, "+"], action: `Zoom the editor or preview in (the one with focus, or ${mod} + wheel over it)` },
        { keys: [mod, "−"], action: "Zoom it out" },
        { keys: [mod, "0"], action: "Editor back to 100%; preview fits its pane" },
        { keys: chip("settings"), action: "Settings (theme)" },
        { keys: chip("shortcuts"), action: "This list" },
      ],
    },
  ]
  if (desktop) {
    groups.push({
      title: "Files (desktop)",
      items: [
        { keys: chip("new-page"), action: "New page" },
        { keys: chip("open"), action: "Open a .typ file" },
        { keys: chip("save"), action: "Save to the linked file" },
        { keys: chip("save-as"), action: "Save as…" },
        { keys: chip("close-window"), action: "Close the window" },
        { keys: chip("quit"), action: "Quit" },
      ],
    })
    if (!mac) {
      groups.push({
        title: "Menu bar (desktop)",
        items: [
          { keys: chip("hide-menu-bar"), action: "Hide or show the menu bar" },
          { keys: ["Alt"], action: "Show a hidden menu bar once" },
        ],
      })
    }
  }
  return groups
}
