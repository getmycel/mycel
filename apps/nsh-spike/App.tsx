import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "./src/shell/theme";
import Workspace from "./Workspace"; // compiled from Workspace.vue by nsh-vue

// The stored colour theme, applied as soon as it has loaded (Mycel's light and
// dark, following the system, until then).
void startTheme();

mount(() => (
  <Window id="main" title="Mycel" defaultSize={{ width: 1280, height: 820 }} minSize={{ width: 720, height: 480 }} restoreBounds>
    <Workspace />
  </Window>
));
