// The real editor, engine, preview and rail in the shell (`PanesFixture.vue`),
// for `panes.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../shell/theme";
import { PanesFixture } from "#components"; // compiled from PanesFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Panes" defaultSize={{ width: 1280, height: 820 }}>
    <PanesFixture numbered />
  </Window>
));
