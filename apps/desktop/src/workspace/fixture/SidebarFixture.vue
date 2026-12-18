<script setup lang="ts">
// The sidebar with a workspace in memory (`memoryBackend`), for the headless
// tests: what the window would show is the id the sidebar asked to open.
//
//   Notes (folder, open)   Chapter 1, Chapter 2
//   Ideas (folder)         Sketch
//   Second, Third, Fourth, Fifth, Sixth, Seventh   (nine pages: Recent shows)
//   thesis.typ             an open file, with unsaved changes
import { Text, View } from "nsh"
import { ref } from "vue"
import ToastStack from "../../dialogs/ToastStack.vue"
import AppShell from "../../shell/AppShell.vue"
import { askClose, confirmDelete, confirmDeleteWorkspace } from "../confirm"
import { useWorkspaceCommands } from "../commands"
import { memoryBackend } from "../memory"
import { createWorkspaceStore } from "../store"
import HeaderTitle from "../HeaderTitle.vue"
import WorkspaceSidebar from "../WorkspaceSidebar.vue"

const bytes = (text: string) => new TextEncoder().encode(text)
const backend = memoryBackend({
  pages: [
    { id: "notes", kind: "folder", title: "Notes", order: 1 },
    { id: "c1", parentId: "notes", title: "Chapter 1", order: 1 },
    { id: "c2", parentId: "notes", title: "Chapter 2", order: 2 },
    { id: "ideas", kind: "folder", title: "Ideas", order: 2 },
    { id: "sketch", parentId: "ideas", title: "Sketch", order: 1 },
    { id: "second", title: "Second", order: 3 },
    { id: "third", title: "Third", order: 4 },
    { id: "fourth", title: "Fourth", order: 5 },
    { id: "fifth", title: "Fifth", order: 6 },
    { id: "sixth", title: "Sixth", order: 7 },
    { id: "seventh", title: "Seventh", order: 8 },
    { id: "thesis", title: "thesis", file: "/home/me/docs/thesis.typ" },
  ],
  workspaces: [
    { id: "w1", name: "Mycel", createdAt: 1 },
    { id: "w2", name: "Work", createdAt: 2 },
  ],
  // "Join a synced workspace…" brings this page.
  joined: [{ id: "laptop-page", title: "From the laptop", order: 1 }],
  folders: ["/home/me/projects"],
  projects: {
    "/home/me/thesis": [
      { path: "/home/me/thesis/main.typ", rel: "main.typ", title: "main" },
      { path: "/home/me/thesis/old/draft.typ", rel: "old/draft.typ", title: "draft" },
    ],
    "/home/me/projects": [
      { path: "/home/me/projects/report/main.typ", rel: "report/main.typ", title: "report" },
      { path: "/home/me/projects/letter.typ", rel: "letter.typ", title: "letter" },
    ],
  },
  // Import → Folder… picks this one and reads every file in it, as a drop does.
  picks: ["/home/me/thesis"],
  // What a drop on the sidebar (or a picked folder) reads, by its path.
  dropped: {
    "/home/me/thesis": [
      { path: "thesis/intro.typ", data: bytes("Intro") },
      { path: "thesis/main.typ", data: bytes('= Thesis\n#include "intro.typ"') },
      { path: "thesis/refs.bib", data: bytes("@book{a}") },
    ],
    "/home/me/drop/memo": [
      { path: "memo/main.typ", data: bytes("= Memo") },
      { path: "memo/logo.svg", data: bytes("<svg/>") },
    ],
  },
  // Word and Markdown, converted as `files.convertDocument` does, in brief.
  convert: async (name) => ({ source: `= ${name}`, files: [], references: [], notes: ["1 comment left out"] }),
})

/** The page the window shows (what the sidebar asked to open last). */
const shown = ref<string | null>(null)
const opened = ref("nothing")
const showPage = (id: string, side: boolean) => {
  opened.value = side ? `${id} beside` : id
  if (!side) shown.value = id
}
const store = createWorkspaceStore(backend, {
  open: showPage,
  removed: (ids) => {
    if (shown.value !== null && ids.includes(shown.value)) shown.value = null
  },
  dirty: (id) => id === "thesis",
  askClose: (_id, name) => askClose(name),
  confirmDelete,
  confirmDeleteWorkspace,
})
void store.start()
useWorkspaceCommands(store, () => shown.value)
</script>

<template>
  <View class="flex-1 bg-background">
    <AppShell sidebarTitle="Pages">
      <template #title>
        <HeaderTitle v-if="shown" :store="store" :pageId="shown ?? ''" :dirty="(id) => id === 'thesis'" @open="(id) => showPage(id, false)" />
      </template>
      <template #sidebar>
        <WorkspaceSidebar :store="store" :selected="shown" :dirty="(id) => id === 'thesis'" @open="showPage" />
      </template>
      <template #editor="{ pane }">
        <View v-if="pane.key === 'a'" class="flex-1 p-4">
          <Text testID="opened" class="text-sm text-foreground">opened: {{ opened }}</Text>
        </View>
      </template>
    </AppShell>
    <!-- What the store says comes as a toast. -->
    <ToastStack />
  </View>
</template>
