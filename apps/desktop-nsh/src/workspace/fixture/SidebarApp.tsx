// The workspace sidebar in the shell with a workspace in memory, for `workspace.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../shell/theme";
import SidebarFixture from "./SidebarFixture"; // compiled from SidebarFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Sidebar" defaultSize={{ width: 1280, height: 820 }}>
    <SidebarFixture />
  </Window>
));
