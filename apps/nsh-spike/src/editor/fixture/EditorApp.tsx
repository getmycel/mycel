// The block editor alone (`EditorFixture.vue`), for `editor.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../shell/theme";
import EditorFixture from "./EditorFixture"; // compiled from EditorFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Editor" defaultSize={{ width: 1024, height: 760 }}>
    <EditorFixture />
  </Window>
));
