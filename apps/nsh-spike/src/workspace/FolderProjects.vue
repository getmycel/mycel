<script setup lang="ts">
// A local folder in the sidebar: the Typst projects found in it, a row each.
// The files on disk are the truth; a project opens as an open file page saved
// back to them. Refresh scans again.
import { Text, View } from "nsh"
import ContextMenu from "../ui/ContextMenu.vue"
import IconButton from "../ui/IconButton.vue"
import NavRow from "../ui/NavRow.vue"
import { projectMenu } from "./menus"
import type { WorkspaceStore } from "./store"
import { nameOf } from "./tree"
import type { FolderProject } from "../native/project"

const props = defineProps<{ store: WorkspaceStore; selectedFile: string | null }>()
const emit = defineEmits<{ open: [project: FolderProject, side: boolean] }>()

/** Where a project sits in the folder, when not at the top. */
const dirOf = (rel: string) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "")
/** A `main.typ` project is named after its folder, so it sits in that folder's parent. */
const where = (project: FolderProject) =>
  project.rel === "main.typ" || project.rel.endsWith("/main.typ") ? dirOf(dirOf(project.rel)) : dirOf(project.rel)

function act(project: FolderProject, action: string) {
  if (action === "open") emit("open", project, false)
  else if (action === "reveal") void props.store.revealProject(project)
}
</script>

<template>
  <View class="gap-px">
    <View class="flex-row items-center pl-3 pr-1">
      <Text role="header" class="flex-1 pb-0.5 pt-2 text-xs font-semibold uppercase text-disk">Documents</Text>
      <IconButton testID="refresh-folder" icon="refresh" label="Refresh" size="sm" :disabled="props.store.projectStatus.value === 'loading'" @press="props.store.refreshProjects()" />
    </View>
    <Text v-if="props.store.folder.value" class="px-3 pb-1 text-xs text-muted-foreground">{{ props.store.folder.value }}</Text>
    <Text v-if="props.store.projectStatus.value === 'loading' && !props.store.projects.value.length" class="px-3 py-1 text-sm text-muted-foreground">
      Looking for Typst documents…
    </Text>
    <Text v-else-if="props.store.projectStatus.value === 'error'" role="alert" class="px-3 py-1 text-sm text-destructive">
      Couldn't read the folder: {{ props.store.projectError.value }}
    </Text>
    <Text v-else-if="props.store.projectStatus.value === 'ready' && !props.store.projects.value.length" class="px-3 py-1 text-sm text-muted-foreground">
      No Typst documents here.
    </Text>
    <ContextMenu v-for="project in props.store.projects.value" :key="project.rel" :items="projectMenu" @select="(action) => act(project, action)">
      <NavRow
        :testID="`project:${project.title}`"
        :label="project.title"
        icon="file"
        disk
        :current="project.path === props.selectedFile"
        :tooltip="project.rel"
        @press="(side) => emit('open', project, side)"
      >
        <template #end>
          <Text v-if="where(project)" class="max-w-24 text-xs text-muted-foreground">{{ where(project) }}</Text>
        </template>
      </NavRow>
    </ContextMenu>
  </View>
</template>
