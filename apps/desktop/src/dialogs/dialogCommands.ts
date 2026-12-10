// The commands this lane owns (menu items, shortcuts, palette entries) and the
// background work that goes with them: the library read at start, the saved
// menu-bar choice, the quiet update check, Close and Quit. Called once, from
// `DialogHost.vue` in the window's component.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { onUnmounted } from "nsh-vue"
import { canStartFromTemplate, openGallery } from "../library/newFromTemplate"
import { refreshLibrary, setLibraryTab, startLibrary, type LibraryTab } from "../library/library"
import { templateOptionsSource } from "../library/optionsSource"
import { register } from "../shell/commands"
import { showDialog, toggleDialog } from "./dialogs"
import { loadLastFormat, startExportCommands } from "./exports"
import { notify } from "./toasts"
import { startMenuBar, MENU_BAR_HIDDEN_NOTICE } from "../shell/menuBar"
import { checkForUpdates, startUpdates } from "./updates"
import { useWindowCommands } from "./windowCommands"

/** Opens the Library on `tab`, or on the tab used last, its lists read again first. */
function openLibrary(tab?: LibraryTab): void {
  if (tab) setLibraryTab(tab)
  void refreshLibrary()
  showDialog("library")
}

/** Registers the commands and starts the background work; both end with the calling component. */
export function useDialogCommands(): void {
  const stops = [
    register("command-palette", () => toggleDialog("palette")),
    register("shortcuts", () => showDialog("shortcuts")),
    register("settings", () => showDialog("settings")),
    register("library", () => openLibrary()),
    register("fonts", () => openLibrary("fonts")),
    register("plugins", () => openLibrary("plugins")),
    register("about", () => showDialog("about")),
    register("check-updates", () => checkForUpdates(true)),
    register("new-from-template", openGallery, canStartFromTemplate),
    register("template-options", () => showDialog("options"), () => templateOptionsSource() !== null),
    startExportCommands(),
    startMenuBar(() => notify(MENU_BAR_HIDDEN_NOTICE)),
  ]
  onUnmounted(() => stops.forEach((stop) => stop()))
  startLibrary()
  startUpdates()
  useWindowCommands()
  void loadLastFormat()
}
