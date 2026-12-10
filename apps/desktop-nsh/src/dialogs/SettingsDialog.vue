<script setup lang="ts">
// Settings (Ctrl+, or the Edit menu): for now one section, Appearance. The
// theme is one of the six, or "Match system" with a theme for the light and
// one for the dark appearance; a slider dims the preview's white pages under
// a dark theme. Every choice applies at once and is kept (`shell/theme.ts`).
import { Scroll, Text, View } from "nsh"
import { computed } from "vue"
import { MAX_PREVIEW_DIM, chooseTheme, themeChoice, type ThemeChoice } from "../shell/theme"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import RadioList from "../ui/RadioList.vue"
import Select from "../ui/Select.vue"
import Slider from "../ui/Slider.vue"
import { hideDialog, isDialogOpen } from "./dialogs"
import { dimReading, families, schemeOptions, systemOption, themeOptions } from "./settings"
import { railSide } from "../pane/prefs"
import type { RadioOption } from "../ui/types"

const open = computed(() => isDialogOpen("settings"))
/** Which side of the editor the contents and files rail is on. */
const railSides: readonly RadioOption[] = [
  { value: "left", label: "Left of the editor" },
  { value: "right", label: "Right of the editor" },
]
void railSide.load()
const choice = computed(() => themeChoice.value)
const system = computed(() => choice.value.mode === "system")
const matchSystem = computed(() => [systemOption(choice.value.light, choice.value.dark)])
const groups = families().map((family) => ({ name: family.name, options: themeOptions(family.themes) }))
const lightPicks = schemeOptions("light")
const darkPicks = schemeOptions("dark")

/** The theme in effect as the lists' one value. */
const mode = computed(() => choice.value.mode)

/** Applies at once; a device that refuses to store it still shows the choice. */
function set(next: Partial<ThemeChoice>) {
  chooseTheme(next).catch((error: unknown) => console.warn(`the theme couldn't be saved: ${String(error)}`))
}
</script>

<template>
  <Dialog testID="settings" :open="open" title="Settings" size="lg" tall @update:open="(o) => !o && hideDialog('settings')">
    <Scroll class="flex-1">
      <View class="gap-5 pr-3">
        <View class="gap-3">
          <Text role="header" class="text-sm font-semibold text-muted-foreground">Appearance</Text>
          <Text class="text-sm font-medium text-foreground">Theme</Text>
          <RadioList testID="theme-system" :options="matchSystem" :modelValue="mode" accessibilityLabel="Match system" columns @update:modelValue="(v) => set({ mode: v })" />
          <View v-for="group in groups" :key="group.name" class="gap-1.5">
            <Text role="header" class="text-xs font-semibold text-muted-foreground">{{ group.name }}</Text>
            <RadioList
              :testID="`theme-${group.name}`"
              :options="group.options"
              :modelValue="mode"
              :accessibilityLabel="`${group.name} themes`"
              columns
              @update:modelValue="(v) => set({ mode: v })"
            />
          </View>
        </View>
        <View v-if="system" class="flex-row gap-4">
          <View class="flex-1">
            <Select testID="theme-light" label="When the system is light" :modelValue="choice.light" :options="lightPicks" @update:modelValue="(v) => set({ light: v })" />
          </View>
          <View class="flex-1">
            <Select testID="theme-dark" label="When the system is dark" :modelValue="choice.dark" :options="darkPicks" @update:modelValue="(v) => set({ dark: v })" />
          </View>
        </View>
        <View class="max-w-sm gap-1.5">
          <Slider
            testID="preview-dim"
            label="Dim preview pages in dark themes"
            :modelValue="choice.previewDim"
            :min="0"
            :max="MAX_PREVIEW_DIM"
            :step="5"
            :format="dimReading"
            @update:modelValue="(v) => set({ previewDim: v })"
          />
          <Text class="text-xs text-muted-foreground">Turns the white paper grey, easier on the eyes at night. Light themes and exports keep the real colours.</Text>
        </View>
        <View class="gap-3">
          <Text role="header" class="text-sm font-semibold text-muted-foreground">Layout</Text>
          <Text class="text-sm font-medium text-foreground">Contents and files</Text>
          <RadioList
            testID="rail-side"
            :options="railSides"
            :modelValue="railSide.get()"
            accessibilityLabel="Contents and files"
            columns
            @update:modelValue="(v) => railSide.set(v === 'right' ? 'right' : 'left')"
          />
        </View>
      </View>
    </Scroll>
    <template #footer>
      <Button testID="settings-close" label="Close" variant="outline" @press="() => hideDialog('settings')" />
    </template>
  </Dialog>
</template>
