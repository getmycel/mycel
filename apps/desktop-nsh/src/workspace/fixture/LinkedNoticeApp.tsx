// An open file's page whose file changed on disk, for `linked.test.tsx`: the
// notice and its two ways out, over fake file calls that log what they did.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../shell/theme";
import LinkedNoticeFixture from "./LinkedNoticeFixture"; // compiled from LinkedNoticeFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Linked file" defaultSize={{ width: 900, height: 600 }}>
    <LinkedNoticeFixture />
  </Window>
));
