import { mount, platform } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "./src/shell/theme";
import { fixKeptPlacement } from "./src/shell/windowPlacement";
import { Workspace } from "#components"; // compiled from Workspace.vue by nsh-vue

const DEFAULT_SIZE = { width: 1280, height: 800 };

// The stored colour theme, applied as soon as it has loaded (Mycel's light and
// dark, following the system, until then).
void startTheme();

// A window kept maximized reopens with its content at the right size (nsh 0.9's Linux
// host only: the other hosts restore their own placement).
if (platform.os === "linux") await fixKeptPlacement("main", DEFAULT_SIZE);

mount(() => (
  <Window id="main" title="Mycel" defaultSize={DEFAULT_SIZE} minSize={{ width: 720, height: 480 }} restoreBounds>
    <Workspace />
  </Window>
));
