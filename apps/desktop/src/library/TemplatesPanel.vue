<script setup lang="ts">
// The Library's Templates tab: the workspace's own templates ("My templates"),
// Typst packages added as a folder or an archive and available to every page as
// `@local/name:version`. The gallery only chooses among them; adding and
// removing happen here.
import { Text, View } from "nsh"
import { computed, ref } from "vue"
import { isNotNative } from "../native/not-native"
import Button from "../ui/Button.vue"
import Thumbnail from "../ui/Thumbnail.vue"
import { libraryPackagesNow, libraryUnavailable, removePackage, uploadPackage, uploadPackageFolder, type Status } from "./library"
import { pickFiles } from "./pick"

const packages = computed(() => libraryPackagesNow())
const unavailable = computed(() => libraryUnavailable())
/** The last action's outcome, shown in the panel. */
const status = ref<Status | null>(null)
const busy = ref(false)

const failure = (what: string, error: unknown): Status => ({
  text: isNotNative(error) ? `${what} isn't available yet.` : `${what}: ${error instanceof Error ? error.message : String(error)}`,
  error: true,
})

async function run(what: string, action: () => Promise<string | null>) {
  busy.value = true
  status.value = { text: "Uploading…", error: false }
  try {
    const text = await action()
    status.value = text === null ? null : { text, error: false }
  } catch (error) {
    status.value = failure(what, error)
  } finally {
    busy.value = false
  }
}

async function addArchive() {
  await run("Couldn't upload", async () => {
    const [file] = await pickFiles("Typst package", ["zip", "gz", "tgz"])
    return file ? uploadPackage(file.name, file.data) : null
  })
}

async function addFolder() {
  await run("Couldn't upload", uploadPackageFolder)
}

async function remove(spec: string, name: string, version: string) {
  try {
    await removePackage(spec)
    status.value = { text: `Removed ${name} ${version}. Pages that use it keep their content.`, error: false }
  } catch (error) {
    status.value = failure("Couldn't remove it", error)
  }
}
</script>

<template>
  <View class="gap-3">
    <Text class="text-sm text-muted-foreground">
      Upload a Typst package (a folder or .zip with a typst.toml) to use it in every page as @local/name:version. Packages with a [template] section also appear in New from template.
    </Text>
    <View class="flex-row gap-2">
      <Button testID="upload-folder" label="Upload folder…" variant="outline" :disabled="busy" @press="addFolder" />
      <Button testID="upload-zip" label="Upload .zip…" variant="outline" :disabled="busy" @press="addArchive" />
    </View>
    <Text v-if="status" testID="templates-status" :class="`text-sm ${status?.error ? 'text-destructive' : 'text-muted-foreground'}`">{{ status?.text }}</Text>

    <Text v-if="packages.length === 0" testID="templates-empty" class="py-6 text-center text-sm text-muted-foreground">
      {{ unavailable ? "The library isn't available yet." : "No templates of your own yet." }}
    </Text>
    <View v-else class="gap-2">
      <View
        v-for="t in packages"
        :key="t.spec"
        :testID="`template:${t.spec}`"
        class="flex-row items-start gap-3 rounded-(--radius) border border-border px-3 py-2"
      >
        <Thumbnail :name="t.name" :src="t.thumbnail" />
        <View class="min-w-0 flex-1">
          <Text class="text-sm font-medium text-foreground">{{ `${t.name} ${t.version}` }}</Text>
          <Text class="font-mono text-xs text-muted-foreground">{{ t.spec }}</Text>
          <Text class="text-sm text-muted-foreground">{{ t.isTemplate ? t.description : `A package without a starter: use it with #import "${t.spec}"` }}</Text>
        </View>
        <Button :testID="`remove-template:${t.spec}`" label="Remove" :tooltip="`Remove ${t.name} ${t.version} from My templates`" variant="outline" size="sm" @press="() => remove(t.spec, t.name, t.version)" />
      </View>
    </View>
  </View>
</template>
