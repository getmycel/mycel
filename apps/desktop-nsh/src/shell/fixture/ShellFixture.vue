<script setup lang="ts">
// The shell with probes in its slots, for `shell.test.tsx`: each pane slot
// shows the pane it is in and its live mode, and the editor slot counts how
// often its content is made. Page commands stand in for the page's: choosing
// one is shown.
import { Text } from "nsh"
import { ref } from "vue"
import Button from "../../ui/Button.vue"
import AppShell from "../AppShell.vue"
import { lastAnnounced } from "../announcer"
import { useCommand } from "../commands"
import MountProbe from "./MountProbe.vue"

const ran = ref("nothing ran")
useCommand("template-options", () => (ran.value = "ran template-options"))
useCommand("files", () => (ran.value = "ran files"))
useCommand("export", () => (ran.value = "ran export"))
useCommand("delete", () => (ran.value = "ran delete"))
useCommand("close-file", () => (ran.value = "ran close-file"), () => false)
</script>

<template>
  <AppShell sidebarTitle="Probe" :paneTitles="() => ({ a: 'Alpha', b: 'Beta' })">
    <template #title><Text class="text-sm text-foreground">Fixture</Text></template>
    <template #status><Text testID="status" class="text-xs text-muted-foreground">Compiled</Text></template>
    <template #sidebar><Text class="px-4 text-sm text-foreground">Sidebar content</Text></template>
    <template #editorStrip="{ pane }"><Text class="text-xs text-muted-foreground">Strip {{ pane.key }}</Text></template>
    <template #editor="{ pane }">
      <MountProbe :name="`editor-${pane.key}`" />
      <Text v-if="pane.key === 'a'" testID="ran" class="text-xs text-muted-foreground">{{ ran }}</Text>
      <Text v-if="pane.key === 'a'" testID="announced" class="text-xs text-muted-foreground">announced: {{ lastAnnounced() }}</Text>
    </template>
    <template #rail="{ pane }"><Text class="w-8 text-xs text-muted-foreground">rail {{ pane.key }}</Text></template>
    <template #preview="{ pane }">
      <Text :testID="`mode:${pane.key}`" class="p-4 text-sm text-foreground">{{ pane.key }} {{ pane.mode }}{{ pane.focused ? " focused" : "" }}</Text>
      <Button :testID="`act:${pane.key}`" :label="`Act in ${pane.key}`" size="sm" />
    </template>
  </AppShell>
</template>
