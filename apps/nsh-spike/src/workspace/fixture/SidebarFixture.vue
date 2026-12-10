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
import AppShell from "../../shell/AppShell.vue"
import { askClose, confirmDelete, confirmDeleteWorkspace } from "../confirm"
import { useWorkspaceCommands } from "../commands"
import { memoryBackend } from "../memory"
import { createWorkspaceStore } from "../store"
import HeaderTitle from "../HeaderTitle.vue"
import WorkspaceSidebar from "../WorkspaceSidebar.vue"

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
    { id: "w1", name: "Mycel", prefix: "", createdAt: 1 },
    { id: "w2", name: "Work", prefix: "w2:", createdAt: 2 },
  ],
  folders: ["/home/me/projects"],
  projects: {
    "/home/me/projects": [
      { path: "/home/me/projects/report/main.typ", rel: "report/main.typ", title: "report" },
      { path: "/home/me/projects/letter.typ", rel: "letter.typ", title: "letter" },
    ],
  },
  picks: ["/home/me/more"],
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
  </View>
</template>
