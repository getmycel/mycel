<script setup lang="ts">
// New from template: a gallery with the workspace's own templates ("My
// templates", added in the Library) above Typst Universe's, and a search over
// both. Choosing one starts a new page from its starter. Offline it shows the
// list saved last time and says so.
import { Scroll, Text, View } from "nsh"
import { computed, ref, watch } from "vue"
import { hideDialog, isDialogOpen, showDialog } from "../dialogs/dialogs"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import MediaCard from "../ui/MediaCard.vue"
import TextField from "../ui/TextField.vue"
import { catalogIsLoading, catalogNow, libraryPackagesNow, loadCatalog, setLibraryTab } from "./library"
import { chooseTemplate } from "./newFromTemplate"

/** Enough cards to browse without building ~900 at once; search narrows the rest. */
const LIMIT = 120

const open = computed(() => isDialogOpen("gallery"))
const query = ref("")
const words = computed(() => query.value.toLowerCase().split(/\s+/).filter(Boolean))

const catalog = computed(() => catalogNow())
const loading = computed(() => catalogIsLoading())
const matches = computed(() =>
  (catalog.value?.templates ?? []).filter((t) => {
    const haystack = `${t.name} ${t.description} ${t.keywords.join(" ")} ${t.categories.join(" ")}`.toLowerCase()
    return words.value.every((w) => haystack.includes(w))
  }),
)
const shown = computed(() => matches.value.slice(0, LIMIT))
const mine = computed(() =>
  libraryPackagesNow().filter((t) => words.value.every((w) => `${t.name} ${t.description}`.toLowerCase().includes(w))),
)
const hasMine = computed(() => libraryPackagesNow().length > 0)

const standing = computed(() => {
  const c = catalog.value
  if (c?.error) return `Couldn't load templates: ${c.error}`
  if (!c) return loading.value ? "Loading templates…" : ""
  if (matches.value.length > LIMIT) return `Showing ${LIMIT} of ${matches.value.length} templates; search to narrow them down.`
  return `${matches.value.length} templates`
})
const savedOn = computed(() => {
  const at = catalog.value?.savedAt
  return at === undefined ? null : new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" })
})

// Each opening starts with an empty search and a fresh look at the catalog.
watch(open, (now) => {
  if (now) void loadCatalog()
  else query.value = ""
})

function manage() {
  setLibraryTab("templates")
  showDialog("library")
}
</script>

<template>
  <Dialog testID="gallery" :open="open" title="New from template" description="Your own templates and those from Typst Universe. Choosing one starts a new page from its starter." size="xl" tall @update:open="(o) => !o && hideDialog('gallery')">
    <TextField testID="gallery-search" label="Search templates" v-model="query" returnKeyType="done" />
    <Scroll class="mt-3 flex-1">
      <View class="gap-3 pr-3">
        <View class="flex-row items-center justify-between gap-2">
          <Text role="header" class="text-base font-semibold text-foreground">My templates</Text>
          <Button testID="gallery-manage" label="Manage in Library…" variant="outline" size="sm" @press="manage" />
        </View>
        <Text v-if="!hasMine" class="text-sm text-muted-foreground">
          No templates of your own yet. Upload a Typst package (a folder or .zip with a typst.toml) in the Library to use it here and in every page as @local/name:version.
        </Text>
        <View v-else class="flex-row flex-wrap gap-3">
          <MediaCard
            v-for="t in mine"
            :key="t.spec"
            :testID="`card:${t.spec}`"
            :title="t.name"
            :subtitle="`@local · ${t.version}`"
            :description="t.isTemplate ? t.description : `A package without a starter: use it with #import ${t.spec}`"
            :image="t.thumbnail"
            :disabled="!t.isTemplate"
            @press="() => chooseTemplate(t.spec)"
          />
        </View>

        <Text role="header" class="text-base font-semibold text-foreground">Typst Universe</Text>
        <Text testID="gallery-status" class="text-sm text-muted-foreground">{{ standing }}</Text>
        <Text v-if="savedOn" testID="gallery-offline" class="text-sm text-muted-foreground">
          {{ `Offline: this is the template list saved on ${savedOn}. Templates you haven't used on this device need a connection to start.` }}
        </Text>
        <View class="flex-row flex-wrap gap-3">
          <MediaCard
            v-for="t in shown"
            :key="t.spec"
            :testID="`card:${t.spec}`"
            :title="t.name"
            :subtitle="t.version"
            :description="t.description"
            :image="t.thumbnailUrl"
            @press="() => chooseTemplate(t.spec)"
          />
        </View>
      </View>
    </Scroll>
    <template #footer>
      <Button testID="gallery-close" label="Close" variant="outline" @press="() => hideDialog('gallery')" />
    </template>
  </Dialog>
</template>
