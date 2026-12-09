<script setup lang="ts">
// The shell with probes in its slots, for `shell.test.tsx`: each pane slot
// shows the pane it is in and its live mode, and the editor slot counts how
// often its content is made.
import { Text } from "nsh"
import AppShell from "../AppShell.vue"
import Button from "../../ui/Button.vue"
import MountProbe from "./MountProbe.vue"
</script>

<template>
  <AppShell sidebarTitle="Probe" :paneTitles="() => ({ a: 'Alpha', b: 'Beta' })">
    <template #title><Text class="text-sm text-foreground">Fixture</Text></template>
    <template #status><Text testID="status" class="text-xs text-muted-foreground">Compiled</Text></template>
    <template #sidebar><Text class="px-4 text-sm text-foreground">Sidebar content</Text></template>
    <template #editorStrip="{ pane }"><Text class="text-xs text-muted-foreground">Strip {{ pane.key }}</Text></template>
    <template #editor="{ pane }"><MountProbe :name="`editor-${pane.key}`" /></template>
    <template #rail="{ pane }"><Text class="w-8 text-xs text-muted-foreground">rail {{ pane.key }}</Text></template>
    <template #preview="{ pane }">
      <Text :testID="`mode:${pane.key}`" class="p-4 text-sm text-foreground">{{ pane.key }} {{ pane.mode }}{{ pane.focused ? " focused" : "" }}</Text>
      <Button :testID="`act:${pane.key}`" :label="`Act in ${pane.key}`" size="sm" />
    </template>
  </AppShell>
</template>
