// The whole window in a narrow frame (760 points: below the two-pane breakpoint), for `windowWiring.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../shell/theme";
import Workspace from "../../../Workspace"; // compiled from Workspace.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Mycel" defaultSize={{ width: 760, height: 820 }}>
    <Workspace />
  </Window>
));
