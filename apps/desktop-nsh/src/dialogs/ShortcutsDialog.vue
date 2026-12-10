<script setup lang="ts">
// Keyboard shortcuts and Typst typing shortcuts (Ctrl+/ or Help): the lists
// main's dialog has, in its order. App shortcuts come from the command
// registry's keys, so a rebound command shows its new key here.
import { Scroll, Text, View, platform } from "nsh"
import { computed } from "vue"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import { hideDialog, isDialogOpen } from "./dialogs"
import { shortcutGroups } from "./shortcuts"

const groups = computed(() => shortcutGroups(platform.os === "macos", platform.desktop))
const open = computed(() => isDialogOpen("shortcuts"))
</script>

<template>
  <Dialog testID="shortcuts" :open="open" title="Keyboard shortcuts" size="lg" tall @update:open="(o) => !o && hideDialog('shortcuts')">
    <Scroll class="flex-1">
      <View class="gap-5 pr-3">
        <View v-for="group in groups" :key="group.title" class="gap-1.5">
          <Text role="header" class="text-sm font-semibold text-muted-foreground">{{ group.title }}</Text>
          <View v-for="item in group.items" :key="item.action" class="flex-row items-start gap-6">
            <View class="w-44 flex-row flex-wrap gap-1">
              <View v-for="key in item.keys" :key="key" class="rounded-(--radius-sm) border border-border bg-card px-1.5">
                <Text class="font-mono text-xs text-foreground">{{ key }}</Text>
              </View>
            </View>
            <Text class="min-w-0 flex-1 text-sm text-foreground">{{ item.action }}</Text>
          </View>
        </View>
      </View>
    </Scroll>
    <template #footer>
      <Button testID="shortcuts-close" label="Close" variant="outline" @press="() => hideDialog('shortcuts')" />
    </template>
  </Dialog>
</template>
