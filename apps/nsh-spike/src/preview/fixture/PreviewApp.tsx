// The preview and the panes' furniture alone, with a fake engine and a fake
// editor (`PreviewFixture.vue`), for `preview.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../shell/theme";
import PreviewFixture from "./PreviewFixture"; // compiled from PreviewFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Preview" defaultSize={{ width: 1280, height: 820 }}>
    <PreviewFixture />
  </Window>
));
