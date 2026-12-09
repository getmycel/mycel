<script setup lang="ts">
// Everything this lane draws over the window and the commands behind it: the
// dialogs (one open at a time), the questions to the user (`prompt.ts`), and
// the toasts. Mount it once, in the window's component, beside the shell.
import { View } from "nsh"
import LibraryDialog from "../library/LibraryDialog.vue"
import StarterDialog from "../library/StarterDialog.vue"
import TemplateGallery from "../library/TemplateGallery.vue"
import TemplateOptions from "../library/TemplateOptions.vue"
import AboutDialog from "./AboutDialog.vue"
import CommandPalette from "./CommandPalette.vue"
import { useDialogCommands } from "./dialogCommands"
import ExportDialog from "./ExportDialog.vue"
import ImagePicker from "../editor/images/ImagePicker.vue"
import SourceDialog from "../editor/refs/SourceDialog.vue"
import PromptDialog from "./PromptDialog.vue"
import SettingsDialog from "./SettingsDialog.vue"
import ShortcutsDialog from "./ShortcutsDialog.vue"
import ToastStack from "./ToastStack.vue"
import UpdateDialog from "./UpdateDialog.vue"

useDialogCommands()
</script>

<template>
  <View>
    <CommandPalette />
    <ShortcutsDialog />
    <SettingsDialog />
    <LibraryDialog />
    <TemplateGallery />
    <TemplateOptions />
    <ExportDialog />
    <AboutDialog />
    <UpdateDialog />
    <StarterDialog />
    <PromptDialog />
    <SourceDialog />
    <ImagePicker />
    <ToastStack />
  </View>
</template>
