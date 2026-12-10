<script setup lang="ts">
// The dialogs host with a page creator (the sidebar's `useTemplateSink`) that
// only says what it was given, the template the editor would give the options
// dialog, the notices under the header, and buttons that stand for what the
// preview and the compile tell the library.
import { Text, View } from "nsh"
import { ref, shallowRef } from "vue"
import DialogHost from "../../dialogs/DialogHost.vue"
import UpdateNotice from "../../dialogs/UpdateNotice.vue"
import { packageFunctions, type FunctionInfo } from "../../native/engine"
import { run, startCommands } from "../../shell/commands"
import Button from "../../ui/Button.vue"
import BlockedHostPrompt from "../BlockedHostPrompt.vue"
import { setBlockedHosts, setMissingFonts } from "../library"
import MissingFontsNotice from "../MissingFontsNotice.vue"
import { useTemplateSink } from "../newFromTemplate"
import { useTemplateOptions } from "../optionsSource"
import { defaultTemplateAttr, defaultTemplateSignature, type TemplateAttr } from "../templateOptions"

startCommands()

const created = ref("no page yet")
useTemplateSink(async (starter, spec) => {
  created.value = `created from ${spec}: ${starter.entrypoint}`
})

// What the editor gives the Template options dialog: Mycel's default template, or a package's.
const IEEE = "@preview/charged-ieee:0.1.4"
const template = shallowRef<TemplateAttr>(defaultTemplateAttr(null))
const signature = shallowRef<FunctionInfo | undefined>(defaultTemplateSignature)
const ownLayout = ref(false)
const saved = ref("nothing saved")
useTemplateOptions({
  template: () => template.value,
  signature: () => signature.value,
  ownLayout: () => ownLayout.value,
  save: (args) => (saved.value = JSON.stringify(args)),
})

async function useIeee() {
  template.value = { package: IEEE, items: [], name: "ieee", args: [{ name: "title", value: "[Hi]" }] }
  signature.value = undefined
  const functions = await packageFunctions(1, IEEE)
  signature.value = functions.find((f) => f.name === "ieee")
}
</script>

<template>
  <View class="flex-1 bg-background">
    <UpdateNotice />
    <MissingFontsNotice />
    <BlockedHostPrompt />
    <View class="gap-2 p-4">
      <Text testID="created" class="text-sm text-foreground">{{ created }}</Text>
      <Text testID="saved" class="text-sm text-foreground">{{ saved }}</Text>
      <View class="flex-row flex-wrap gap-2">
        <Button testID="open-gallery" label="New from template…" @press="() => run('new-from-template')" />
        <Button testID="open-library" label="Library…" @press="() => run('library')" />
        <Button testID="open-fonts" label="Fonts…" @press="() => run('fonts')" />
        <Button testID="open-plugins" label="Plugins…" @press="() => run('plugins')" />
        <Button testID="open-options" label="Template options…" @press="() => run('template-options')" />
        <Button testID="use-ieee" label="Use IEEE" @press="() => void useIeee()" />
        <Button testID="own-layout" label="Own layout" @press="() => (ownLayout = true)" />
        <Button testID="check-updates" label="Check for updates…" @press="() => run('check-updates')" />
        <Button testID="block-host" label="Block a host" @press="() => setBlockedHosts(['api.example.org'])" />
        <Button testID="miss-fonts" label="Miss fonts" @press="() => setMissingFonts(['Aptos'])" />
      </View>
    </View>
    <DialogHost />
  </View>
</template>
