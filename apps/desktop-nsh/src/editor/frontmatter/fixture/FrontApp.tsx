// The block editor on a document with a template, for `frontmatter.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../../shell/theme";
import { FrontFixture } from "#components"; // compiled from FrontFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Front matter" defaultSize={{ width: 1024, height: 760 }}>
    <FrontFixture />
  </Window>
));
