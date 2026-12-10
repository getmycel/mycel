// The editor beside the real engine's preview (`LooksFixture.vue`), for `looks.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../shell/theme";
import { LooksFixture } from "#components"; // compiled from LooksFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Looks" defaultSize={{ width: 1280, height: 820 }}>
    <LooksFixture />
  </Window>
));
