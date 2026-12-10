// The `ui` gallery (`Gallery.vue`) as an app: `nsh test` presses its controls
// (`gallery.test.tsx`), and the design review screenshots it.
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { startTheme } from "../../shell/theme";
import { Gallery } from "#components"; // compiled from Gallery.vue by nsh-vue

void startTheme();

mount(() => (
  <Window id="main" title="Controls" defaultSize={{ width: 1100, height: 820 }}>
    <Gallery />
  </Window>
));
