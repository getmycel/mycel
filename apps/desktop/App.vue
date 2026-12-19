<!-- The app's window. nsh-vue compiles this file to App.tsx, NSH's entry, which mounts it. -->
<script lang="ts">
// Module code, run once before the window mounts (nsh-vue appends the mount after it).
import { startTheme } from "./src/shell/theme";
import { fixKeptPlacement } from "./src/shell/windowPlacement";

const DEFAULT_SIZE = { width: 1280, height: 800 };

// The stored colour theme, applied as soon as it has loaded (Mycel's light and
// dark, following the system, until then).
void startTheme();

// A window kept maximized reopens with its content at the right size (nsh 0.9 on Linux).
await fixKeptPlacement("main", DEFAULT_SIZE);
</script>

<script setup lang="ts">
import { Window } from "nsh/desktop";
import Workspace from "./Workspace.vue";
</script>

<template>
  <Window id="main" title="Mycel" :defaultSize="DEFAULT_SIZE" :minSize="{ width: 720, height: 480 }" restoreBounds>
    <Workspace />
  </Window>
</template>
