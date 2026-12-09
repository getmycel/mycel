<script setup lang="ts">
// The Library's Plugins tab: Typst packages with a `[tool.mycel]` manifest.
// Lists the built-in plugins, the installed ones (removable) and the sites
// documents were allowed to fetch from; installs a plugin from Typst Universe
// or the library after showing what it may fetch and the commands it adds.
import { Text, View } from "nsh"
import { computed, ref } from "vue"
import type { PluginManifest } from "../native/engine"
import { isNotNative } from "../native/not-native"
import Button from "../ui/Button.vue"
import TextField from "../ui/TextField.vue"
import {
  PLUGIN_SPEC,
  allowedHostsNow,
  builtinPluginsNow,
  inspectPlugin,
  installReviewedPlugin,
  installedPluginsNow,
  pluginChoices,
  stopAllowingSite,
  uninstallPlugin,
  type Status,
} from "./library"

const builtin = computed(() => builtinPluginsNow())
const installed = computed(() => installedPluginsNow())
const hosts = computed(() => allowedHostsNow())
const choices = computed(() => pluginChoices())

const spec = ref("")
/** The manifest being reviewed before install. */
const candidate = ref<PluginManifest | null>(null)
const status = ref<Status | null>(null)
const busy = ref(false)

const hostsText = (list: readonly string[]) => (list.length ? list.join(", ") : "nothing")
const commandsText = (commands: readonly { label: string }[], none: string) => (commands.length ? commands.map((c) => c.label).join(", ") : none)
const reason = (error: unknown) => (isNotNative(error) ? "plugins aren't available yet" : error instanceof Error ? error.message : String(error))

async function check() {
  const wanted = spec.value.trim()
  candidate.value = null
  if (!PLUGIN_SPEC.test(wanted)) {
    status.value = { text: "Enter a package like @preview/name:0.1.0 or @local/name:0.1.0.", error: true }
    return
  }
  busy.value = true
  status.value = { text: `Reading ${wanted}…`, error: false }
  try {
    candidate.value = await inspectPlugin(wanted)
    status.value = null
  } catch (error) {
    status.value = { text: reason(error), error: true }
  } finally {
    busy.value = false
  }
}

async function install() {
  const manifest = candidate.value
  if (!manifest) return
  try {
    await installReviewedPlugin(manifest)
    status.value = { text: `Installed ${manifest.spec}. Its commands are in the # menu.`, error: false }
    candidate.value = null
    spec.value = ""
  } catch (error) {
    status.value = { text: `Couldn't install ${manifest.spec}: ${reason(error)}`, error: true }
  }
}

async function remove(pluginSpec: string) {
  try {
    await uninstallPlugin(pluginSpec)
  } catch (error) {
    status.value = { text: `Couldn't remove ${pluginSpec}: ${reason(error)}`, error: true }
  }
}

async function forget(host: string) {
  try {
    await stopAllowingSite(host)
  } catch (error) {
    status.value = { text: `Couldn't stop allowing ${host}: ${reason(error)}`, error: true }
  }
}
</script>

<template>
  <View class="gap-3">
    <Text class="text-sm text-muted-foreground">
      A plugin is a Typst package that adds commands to the # menu. Pages may only fetch data from the sites a plugin was allowed, or that you allow when a page asks.
    </Text>

    <Text role="header" class="text-sm font-semibold text-foreground">Installed</Text>
    <View class="gap-2">
      <View v-for="plugin in builtin" :key="plugin.spec" :testID="`plugin:${plugin.spec}`" class="gap-0.5 rounded-(--radius) border border-border px-3 py-2">
        <View class="flex-row items-center justify-between gap-3">
          <Text class="min-w-0 flex-1 font-mono text-sm text-foreground">{{ plugin.spec }}</Text>
          <Text class="text-xs text-muted-foreground">Comes with Mycel</Text>
        </View>
        <Text v-if="plugin.description" class="text-sm text-foreground">{{ plugin.description }}</Text>
        <Text class="text-xs text-muted-foreground">{{ `Fetches from ${hostsText(plugin.permissions.http)} · ${commandsText(plugin.commands, 'no commands')}` }}</Text>
      </View>
      <View v-for="plugin in installed" :key="plugin.spec" :testID="`plugin:${plugin.spec}`" class="gap-0.5 rounded-(--radius) border border-border px-3 py-2">
        <View class="flex-row items-center justify-between gap-3">
          <Text class="min-w-0 flex-1 font-mono text-sm text-foreground">{{ plugin.spec }}</Text>
          <Button :testID="`remove-plugin:${plugin.spec}`" label="Remove" :tooltip="`Remove ${plugin.spec}`" variant="outline" size="sm" @press="() => remove(plugin.spec)" />
        </View>
        <Text v-if="plugin.description" class="text-sm text-foreground">{{ plugin.description }}</Text>
        <Text class="text-xs text-muted-foreground">{{ `Fetches from ${hostsText(plugin.hosts)} · ${commandsText(plugin.commands, 'no commands')}` }}</Text>
      </View>
    </View>

    <Text role="header" class="text-sm font-semibold text-foreground">Install a plugin</Text>
    <View class="flex-row items-end gap-2">
      <View class="min-w-0 flex-1">
        <TextField testID="plugin-spec" label="Plugin package" v-model="spec" placeholder="@preview/name:0.1.0" returnKeyType="done" @submit="check" />
      </View>
      <Button testID="check-plugin" label="Check" variant="outline" :disabled="busy" @press="check" />
    </View>
    <Text v-if="choices.length" class="text-xs text-muted-foreground">{{ `From the library: ${choices.join(', ')}` }}</Text>

    <View v-if="candidate" testID="plugin-review" class="gap-1 rounded-(--radius) border border-primary px-3 py-2" accessibilityLabel="Review plugin">
      <Text class="font-mono text-sm text-foreground">{{ candidate?.spec }}</Text>
      <Text v-if="candidate?.description" class="text-sm text-foreground">{{ candidate?.description }}</Text>
      <Text class="text-sm text-foreground">{{ `It may fetch data from: ${hostsText(candidate?.permissions.http ?? [])}` }}</Text>
      <Text class="text-sm text-foreground">{{ `Commands: ${commandsText(candidate?.commands ?? [], 'none')}` }}</Text>
      <View class="flex-row justify-end gap-2">
        <Button testID="cancel-plugin" label="Cancel" variant="outline" size="sm" @press="() => (candidate = null)" />
        <Button testID="install-plugin" label="Install" variant="primary" size="sm" @press="install" />
      </View>
    </View>

    <View v-if="hosts.length" class="gap-1">
      <Text role="header" class="text-sm font-semibold text-foreground">Sites pages may fetch from</Text>
      <View v-for="host in hosts" :key="host" :testID="`host:${host}`" class="h-8 flex-row items-center justify-between gap-3">
        <Text class="font-mono text-sm text-foreground">{{ host }}</Text>
        <Button :testID="`forget-host:${host}`" label="Remove" :tooltip="`Stop allowing ${host}`" variant="outline" size="sm" @press="() => forget(host)" />
      </View>
    </View>

    <Text v-if="status" testID="plugins-status" :class="`text-sm ${status?.error ? 'text-destructive' : 'text-muted-foreground'}`">{{ status?.text }}</Text>
  </View>
</template>
