// The Library, the template gallery and the notices around it, alone (`LibraryFixture.vue`), for `libraryDialogs.test.tsx`.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../shell/theme";
import LibraryFixture from "./LibraryFixture"; // compiled from LibraryFixture.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Library" defaultSize={{ width: 1280, height: 820 }}>
    <LibraryFixture />
  </Window>
));
