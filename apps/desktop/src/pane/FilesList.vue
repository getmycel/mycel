<script setup lang="ts">
// The rail's Files tab: the main document, the chapters it includes in
// reading order, other `.typ` files nothing includes, text sources, assets
// and bundled packages. A row says when the last compile didn't read the
// file ("Not used"). Pressing a row asks the pane to show that file; a row's
// cross, or Delete on it, asks before removing it (a package row removes the
// package's files); "Remove unused" asks once for every unused row and "Add
// files…" shows the file dialog. The list only says what to do, the pane
// does it.
import { Scroll, Text, View } from "nsh"
import { computed } from "vue"
import { confirm } from "../dialogs/prompt"
import { pickFiles, type PickedBytes } from "../library/pick"
import Button from "../ui/Button.vue"
import IconButton from "../ui/IconButton.vue"
import ListRow from "../ui/ListRow.vue"
import { fileGroups, unusedRows, type FileRow } from "./fileGroups"
import type { PageFileEntry } from "./pageFiles"

const props = defineProps<{
  entries: readonly PageFileEntry[]
  /** The `.typ` files the main document includes, in reading order. */
  includes: readonly string[]
  /** Paths the last settled compile read; `null` while the document has errors. */
  used: ReadonlySet<string> | null
  /** The shown file's path; `null` for the main document. */
  current: string | null
  /** The entry count of each bibliography read so far, shown on its row. */
  bibEntries?: ReadonlyMap<string, number>
}>()
const emit = defineEmits<{
  /** Show a file (`null`: the main document). */
  show: [path: string | null]
  /** The user picked these files to add. */
  add: [files: PickedBytes[]]
  /** The user confirmed deleting these paths. */
  remove: [paths: string[]]
  /** Something went wrong with the file dialog. */
  failed: [message: string]
}>()

const groups = computed(() => fileGroups(props.entries, props.includes, props.used, props.bibEntries))
const unusedList = computed(() => unusedRows(groups.value))
const unused = computed(() => unusedList.value.length)
const info = computed(() => {
  if (props.used === null) return "Whether files are used shows once the document compiles without errors."
  return unused.value ? `${unused.value} ${unused.value === 1 ? "file" : "files"} not used.` : "A file is used when the document reads it."
})

/** Asks before deleting `rows`; `used` says the document reads one of them. */
async function ask(rows: readonly FileRow[], used: boolean) {
  if (!rows.length) return
  const names = rows.map((row) => row.label).join(", ")
  const message = [
    names,
    used ? "The document uses this file; after deleting it, the document shows an error where it's used." : "",
    "Deleted files can't be brought back with undo.",
  ]
    .filter(Boolean)
    .join("\n\n")
  const title = rows.length === 1 ? "Delete this file?" : `Delete ${rows.length} files?`
  if (await confirm(title, message, "Delete", { cancel: "Keep", danger: true })) emit("remove", rows.flatMap((row) => row.files))
}

/** Delete on a focused row asks about that row. */
function onKey(event: { key: string }, row: FileRow) {
  if (event.key === "Delete") void ask([row], !row.unused)
}

async function addFiles() {
  try {
    const files = await pickFiles("Files", [], true)
    if (files.length) emit("add", files)
  } catch (error) {
    emit("failed", `Couldn't add the files: ${error instanceof Error ? error.message : String(error)}`)
  }
}
</script>

<template>
  <View class="min-h-0 flex-1">
    <Scroll testID="files-list" role="navigation" accessibilityLabel="Page files" class="min-h-0 flex-1" contentClass="gap-px p-1">
      <ListRow testID="file:main.typ" label="main.typ" mono :current="props.current === null" @press="emit('show', null)">
        <template #end><Text class="ml-auto text-xs text-muted-foreground">entry</Text></template>
      </ListRow>
      <View v-for="group in groups" :key="group.id" :testID="`file-group:${group.id}`" class="gap-px">
        <Text role="header" class="px-2 pt-2 pb-1 text-xs font-semibold text-muted-foreground">{{ group.label }}</Text>
        <View v-for="row in group.rows" :key="row.path" class="flex-row items-center" @keyDown="(event) => onKey(event, row)">
          <ListRow
            fill
            :testID="`file:${row.path}`"
            :label="row.label"
            mono
            :dim="group.dimmed"
            :current="!row.package && props.current === row.path"
            @press="!row.package && emit('show', row.path)"
          >
            <template #end>
              <Text v-if="row.detail" class="ml-auto text-xs text-muted-foreground">{{ row.detail }}</Text>
              <Text v-if="row.unused" :testID="`unused:${row.path}`" class="text-xs text-warn">Not used</Text>
            </template>
          </ListRow>
          <IconButton :testID="`delete:${row.path}`" icon="close" size="sm" :label="`Delete ${row.label}`" @press="() => void ask([row], !row.unused)" />
        </View>
      </View>
    </Scroll>
    <View class="gap-1.5 border-t border-border p-2">
      <Text testID="files-info" class="text-xs text-muted-foreground">{{ info }}</Text>
      <Button v-if="unused" testID="remove-unused" size="sm" :label="`Remove unused (${unused})`" @press="() => void ask(unusedList, false)" />
      <Button testID="add-files" size="sm" icon="plus" label="Add files…" @press="() => void addFiles()" />
    </View>
  </View>
</template>
