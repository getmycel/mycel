<script setup lang="ts">
// "Add a source": a bibliography entry for the page, filled in as a form or
// pasted (BibTeX, or a DOI looked up at doi.org). Adding hands the entries to
// the question's `save` (which writes the page's `.bib` file); when that fails
// the dialog stays open and says why. Escape and Cancel answer with nothing.
// (`apps/web/src/components/editor/SourceDialog.vue`.)
import { Scroll, Text, View } from "nsh"
import { computed, ref, watch } from "vue"
import Button from "../../ui/Button.vue"
import Dialog from "../../ui/Dialog.vue"
import Segmented from "../../ui/Segmented.vue"
import Select from "../../ui/Select.vue"
import TextField from "../../ui/TextField.vue"
import { citationKey, findDoi, formatBibtex, KEY, parseBibtex, pastedEntries } from "./bibtex"
import { fetchDoiBibtex } from "./doi"
import { answerSource, currentSourceAsk } from "./sourceDialog"

/** Entry types the form offers, with the field naming where each appeared. */
const TYPES = [
  { type: "article", label: "Journal article", container: "journal", containerLabel: "Journal", pages: true, volume: true },
  { type: "book", label: "Book", container: "publisher", containerLabel: "Publisher", pages: false, volume: false },
  { type: "inproceedings", label: "Conference paper", container: "booktitle", containerLabel: "Conference", pages: true, volume: false },
  { type: "incollection", label: "Book chapter", container: "booktitle", containerLabel: "Book", pages: true, volume: false },
  { type: "online", label: "Web page", container: "organization", containerLabel: "Site", pages: false, volume: false },
  { type: "phdthesis", label: "Thesis", container: "school", containerLabel: "University", pages: false, volume: false },
  { type: "techreport", label: "Report", container: "institution", containerLabel: "Institution", pages: false, volume: false },
  { type: "misc", label: "Other", container: "howpublished", containerLabel: "Published as", pages: false, volume: false },
] as const

const MODES = [
  { value: "form", label: "Fill in" },
  { value: "paste", label: "Paste BibTeX or DOI" },
]
const TYPE_OPTIONS = TYPES.map((t) => ({ value: t.type, title: t.label }))

const ask = computed(() => currentSourceAsk())
const open = computed(() => ask.value !== undefined)
const taken = computed(() => ask.value?.taken ?? new Set<string>())

const mode = ref("form")
const type = ref("article")
const authors = ref("")
const title = ref("")
const container = ref("")
const year = ref("")
const volume = ref("")
const pages = ref("")
const url = ref("")
const doiField = ref("")
const key = ref("")
const pasted = ref("")
const busy = ref(false)
/** What went wrong with the lookup or with keeping the source. */
const problem = ref("")
let lookupAbort: AbortController | undefined

/** Each new question starts with an empty form. */
watch(ask, (now, before) => {
  if (!now || now === before) return
  lookupAbort?.abort()
  mode.value = "form"
  type.value = "article"
  for (const field of [authors, title, container, year, volume, pages, url, doiField, key, pasted]) field.value = ""
  busy.value = false
  problem.value = ""
})

const kind = computed(() => TYPES.find((t) => t.type === type.value) ?? TYPES[0])
const autoKey = computed(() => citationKey(authors.value, year.value, title.value, taken.value))
const keyError = computed(() => {
  const k = key.value.trim()
  if (!k) return null
  if (!KEY.test(k)) return "Use letters, digits and _ : . - (starting with a letter, digit or _)."
  return taken.value.has(k) ? `@${k} is already used on this page.` : null
})
const entries = computed(() => pastedEntries(pasted.value, taken.value))
/** A DOI to look up: pasted text with one and no BibTeX entries. */
const doi = computed(() => (entries.value.length ? undefined : findDoi(pasted.value)))
const shown = computed(() => entries.value.flatMap((e) => parseBibtex(e.text)))

const canAdd = computed(() => !busy.value && (mode.value === "form" ? !!title.value.trim() && !keyError.value : entries.value.length > 0 || !!doi.value))
const addLabel = computed(() => {
  if (mode.value === "paste" && !entries.value.length && doi.value) return "Look up DOI"
  const n = mode.value === "paste" ? entries.value.length : 1
  return n > 1 ? `Add ${n} sources` : "Add source"
})
const status = computed(() => {
  if (problem.value) return problem.value
  if (busy.value && doi.value) return `Looking up ${doi.value}…`
  if (doi.value) return `DOI ${doi.value}: look it up at doi.org to get its BibTeX.`
  if (pasted.value.trim() && !entries.value.length) return "No BibTeX entries found."
  return ""
})
const keyHelp = computed(() => `Cited as @${key.value.trim() || autoKey.value}.`)

function cancel() {
  lookupAbort?.abort()
  answerSource(null)
}

async function lookUp(found: string) {
  lookupAbort?.abort()
  const abort = (lookupAbort = new AbortController())
  busy.value = true
  problem.value = ""
  try {
    pasted.value = (await fetchDoiBibtex(found, abort.signal)).trim()
  } catch (error) {
    if (!abort.signal.aborted) problem.value = error instanceof Error ? error.message : String(error)
  } finally {
    if (lookupAbort === abort) busy.value = false
  }
}

/** The form as one BibTeX entry. */
function formEntry(): { text: string; keys: string[] } {
  const k = key.value.trim() || autoKey.value
  const names = authors.value
    .split("\n")
    .map((name) => name.trim())
    .filter(Boolean)
    .join(" and ")
  const t = kind.value
  const text = formatBibtex(k, {
    type: t.type,
    fields: [
      ["author", names],
      ["title", title.value],
      [t.container, container.value],
      ["year", year.value],
      ["volume", t.volume ? volume.value : ""],
      ["pages", t.pages ? pages.value : ""],
      ["doi", doiField.value],
      ["url", url.value],
    ],
  })
  return { text, keys: [k] }
}

async function add() {
  const current = ask.value
  if (!current || !canAdd.value) return
  if (mode.value === "paste" && !entries.value.length && doi.value) return void lookUp(doi.value)
  const added = mode.value === "paste" ? { text: entries.value.map((e) => e.text).join("\n\n"), keys: entries.value.map((e) => e.key) } : formEntry()
  busy.value = true
  problem.value = ""
  try {
    await current.save(added)
    answerSource(added)
  } catch (error) {
    problem.value = error instanceof Error ? error.message : String(error)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Dialog testID="source-dialog" :open="open" title="Add a source" size="md" @update:open="(o) => !o && cancel()">
    <Scroll class="max-h-[460px]">
      <View class="gap-3 pr-3">
        <Segmented testID="source-mode" accessibilityLabel="How" :options="MODES" :modelValue="mode" @update:modelValue="(v) => (mode = v)" />
        <View v-if="mode === 'form'" class="gap-3">
          <Select testID="source-type" label="Type" :options="TYPE_OPTIONS" :modelValue="type" @update:modelValue="(v) => (type = v)" />
          <TextField testID="source-authors" label="Authors" multiline help="One per line, as &quot;Last, First&quot; or &quot;First Last&quot;." :modelValue="authors" @update:modelValue="(v) => (authors = v)" />
          <TextField testID="source-title" label="Title" :modelValue="title" @update:modelValue="(v) => (title = v)" />
          <TextField testID="source-container" :label="kind.containerLabel" :modelValue="container" @update:modelValue="(v) => (container = v)" />
          <View class="flex-row gap-3">
            <View class="w-24"><TextField testID="source-year" label="Year" :modelValue="year" @update:modelValue="(v) => (year = v)" /></View>
            <View v-if="kind.volume" class="w-24"><TextField label="Volume" :modelValue="volume" @update:modelValue="(v) => (volume = v)" /></View>
            <View v-if="kind.pages" class="flex-1"><TextField label="Pages" placeholder="12–34" :modelValue="pages" @update:modelValue="(v) => (pages = v)" /></View>
          </View>
          <TextField label="URL" :modelValue="url" @update:modelValue="(v) => (url = v)" />
          <TextField label="DOI" placeholder="10.1000/xyz" :modelValue="doiField" @update:modelValue="(v) => (doiField = v)" />
          <TextField testID="source-key" label="Key" :placeholder="autoKey" :error="keyError" :help="keyHelp" :modelValue="key" @update:modelValue="(v) => (key = v)" />
        </View>
        <View v-else class="gap-3">
          <TextField
            testID="source-paste"
            label="BibTeX entries, or a DOI or doi.org link"
            multiline
            placeholder="@article{key, author = {…}, title = {…}, year = {…}}"
            :modelValue="pasted"
            @update:modelValue="(v) => (pasted = v)"
          />
          <Text v-if="status" testID="source-status" :class="`text-sm ${problem ? 'text-destructive' : 'text-muted-foreground'}`">{{ status }}</Text>
          <View v-for="entry in shown" :key="entry.key" class="rounded-(--radius) border border-border px-2 py-1">
            <Text class="text-sm font-medium text-foreground">{{ `${entry.text}${entry.detail ? ` – ${entry.detail}` : ""}` }}</Text>
            <Text class="font-mono text-xs text-muted-foreground">{{ `@${entry.key}` }}</Text>
          </View>
        </View>
        <Text v-if="problem && mode === 'form'" testID="source-error" class="text-sm text-destructive">{{ problem }}</Text>
      </View>
    </Scroll>
    <template #footer>
      <Button testID="source-cancel" label="Cancel" variant="outline" @press="cancel" />
      <Button testID="source-add" :label="addLabel" variant="primary" :disabled="!canAdd" :busy="busy" @press="add" />
    </template>
  </Dialog>
</template>
