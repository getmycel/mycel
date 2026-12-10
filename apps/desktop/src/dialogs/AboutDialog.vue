<script setup lang="ts">
// About Mycel (Help menu, the palette): the name, version and build, as the
// sidebar's tooltip and main's notice show them, and the runtime it runs on.
import { Text, View } from "nsh"
import { computed } from "vue"
import { appVersion } from "../native/app"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import { hideDialog, isDialogOpen } from "./dialogs"

const open = computed(() => isDialogOpen("about"))
const info = appVersion()
const version = info.version ? `${info.version}${info.build !== null ? ` (${info.build})` : ""}` : "development"
</script>

<template>
  <Dialog testID="about" :open="open" title="About Mycel" description="A self-hosted workspace for Typst documents." @update:open="(o) => !o && hideDialog('about')">
    <View class="gap-1">
      <Text testID="about-version" class="text-sm text-foreground">{{ `Mycel ${version}` }}</Text>
      <Text class="text-sm text-muted-foreground">{{ `Native Shell ${info.nshVersion}${info.development ? ", a development run" : ""}` }}</Text>
    </View>
    <template #footer>
      <Button testID="about-close" label="Close" variant="outline" @press="() => hideDialog('about')" />
    </template>
  </Dialog>
</template>
