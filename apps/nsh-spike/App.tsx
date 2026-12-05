import { mount } from "nsh";
import { Window } from "nsh/desktop";
import Workspace from "./Workspace"; // compiled from Workspace.vue by nsh-vue

mount(() => (
  <Window id="main" title="Mycel" defaultSize={{ width: 1280, height: 820 }} minSize={{ width: 720, height: 480 }} restoreBounds>
    <Workspace />
  </Window>
));
