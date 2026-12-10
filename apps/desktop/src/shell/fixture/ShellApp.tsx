// The shell alone, filled with probes (`ShellFixture.vue`), for `shell.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../theme";
import { ShellFixture } from "#components"; // compiled from ShellFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Shell" defaultSize={{ width: 1280, height: 820 }}>
    <ShellFixture />
  </Window>
));
