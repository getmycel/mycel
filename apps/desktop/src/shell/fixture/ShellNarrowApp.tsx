// The shell in a narrow window (760 points: below the two-pane breakpoint), for `shell.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../theme";
import { ShellFixture } from "#components"; // compiled from ShellFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Shell" defaultSize={{ width: 760, height: 820 }}>
    <ShellFixture />
  </Window>
));
