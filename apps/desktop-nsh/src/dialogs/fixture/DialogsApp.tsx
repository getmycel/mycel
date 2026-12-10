// The dialogs alone, with fake pages and documents (`DialogsFixture.vue`), for `dialogs.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../shell/theme";
import DialogsFixture from "./DialogsFixture"; // compiled from DialogsFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Dialogs" defaultSize={{ width: 1280, height: 820 }}>
    <DialogsFixture />
  </Window>
));
