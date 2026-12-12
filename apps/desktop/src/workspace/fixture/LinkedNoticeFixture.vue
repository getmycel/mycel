<script setup lang="ts">
// Page `p1`, linked to `/docs/notes.typ`, shown with edits of its own while
// the file changed on disk. The fake file calls log what they were asked to
// do; "Change it outside" fires the file watcher.
import { Text, View } from "nsh"
import type { Page } from "mycel-native"
import { ref, shallowRef } from "vue"
import FileNotice from "../../files/FileNotice.vue"
import type { PageMeta } from "../../native/workspace"
import Button from "../../ui/Button.vue"
import { useLinkedFiles, type LinkedIo, type ProjectIo } from "../linked"

const log = ref<string[]>([])
const note = (line: string) => {
  log.value = [...log.value, line]
}

const pageOf = (source: string): Page => ({ id: "p1", title: "notes", blocks: "{}", source, files: [] })
const page = shallowRef<Page | null>(pageOf("= Mine"))
const source = ref("= Mine")
const pages = {
  page,
  source,
  flush: () => note("flushed"),
  open: async (id: string) => {
    note(`opened ${id}`)
    page.value = null
    source.value = "= Theirs"
    page.value = pageOf("= Theirs")
  },
}

const meta: PageMeta = { id: "p1", kind: "page", parentId: null, order: 1, starred: false, title: "notes", file: "/docs/notes.typ", updatedAt: 1 }
const store = {
  get: (id: string) => (id === meta.id ? meta : undefined),
  say: (text: string) => note(text),
  refresh: async () => {},
  showFile: () => {},
}

let fire: ((state: "changed" | "missing") => void) | undefined
/** Whether the file differs from what Mycel last read or wrote. */
let differs = true
const io: LinkedIo = {
  checkFile: async () => (differs ? "changed" : "same"),
  linkOf: async () => ({ path: meta.file ?? "", saved: "= Hi" }),
  reloadLinked: async (id: string) => {
    differs = false
    note(`reloaded ${id}`)
  },
  saveFile: async (_path: string, text: string, force: boolean) => {
    if (force) differs = false
    note(force ? `wrote ${text} over the file` : "save refused")
    return force ? "saved" : "changed"
  },
  watchFile: (_path: string, listener: (state: "changed" | "missing") => void) => {
    fire = listener
    return () => {
      fire = undefined
    }
  },
}

// The page's one other file, `refs.bib`, changed on disk too: the user is asked, and agrees.
const projectIo: ProjectIo = {
  pageFiles: async () => [{ path: "refs.bib", data: new Uint8Array([64]) }],
  saveProjectFile: async (_path: string, rel: string, _data: Uint8Array, force = false) => {
    note(force ? `wrote ${rel} over its change` : `${rel} changed on disk`)
    return force ? "saved" : "changed"
  },
  confirmOverwrite: async (names: readonly string[]) => {
    note(`asked about ${names.join(", ")}`)
    return true
  },
}

const linked = useLinkedFiles(pages, store, io, projectIo)
const changeOutside = () => {
  differs = true
  fire?.("changed")
}
</script>

<template>
  <View class="flex-1 gap-2 bg-background">
    <FileNotice :doc="linked.notices" />
    <Button label="Change it outside" variant="outline" size="sm" @press="changeOutside" />
    <Text v-for="(line, i) in log" :key="i" class="text-sm text-foreground">{{ line }}</Text>
  </View>
</template>
