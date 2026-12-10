// The block editor with the Add a source dialog, for `references.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../../shell/theme";
import { RefsFixture } from "#components"; // compiled from RefsFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="References" defaultSize={{ width: 1024, height: 760 }}>
    <RefsFixture />
  </Window>
));
