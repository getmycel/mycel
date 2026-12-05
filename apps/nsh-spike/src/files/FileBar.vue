<script setup lang="ts">
// The bar above the document: the application menu, its title (with a dot
// while it has unsaved edits), Save, and what Mycel has to say about its file
// on disk.
//
// The File menu is the application menu (`nsh/desktop`), so each platform
// shows it where its menus go: macOS in its menu bar, Windows and Linux in
// this bar (`MenuBar` draws it). Its items' shortcuts are the app's
// shortcuts. The menu and the Save button call the same commands.
import { Text, View } from "nsh"
import { Button, MenuBar } from "nsh/base"
import { Menu as AppMenu, isAvailable as desktop } from "nsh/desktop"
import { computed, watchEffect } from "vue"
import type { Document } from "./document"

const props = defineProps<{ doc: Document }>()

const d = props.doc
// Top-level refs, which the template reads unwrapped.
const { title, dirty, path, notice, recent } = d

const separator = { type: "separator" } as const

// Set again whenever the recent list changes.
if (desktop) {
  watchEffect(() =>
    AppMenu.setApplicationMenu([
      {
        label: "File",
        submenu: [
          { label: "Open…", shortcut: "mod+o", onSelect: () => void d.open() },
          {
            label: "Open Recent",
            // `disabled` doesn't keep a submenu shut, so an empty list says so.
            submenu: [
              ...(recent.value.length === 0
                ? [{ label: "No Recent Files", disabled: true }]
                : recent.value.map((file) => ({ label: file.label, onSelect: () => void d.openRecent(file.path) }))),
              separator,
              { label: "Clear Recent", disabled: recent.value.length === 0, onSelect: d.clearRecent },
            ],
          },
          separator,
          { label: "Save", shortcut: "mod+s", onSelect: () => void d.save() },
          { label: "Save As…", shortcut: "mod+shift+s", onSelect: () => void d.saveAs() },
        ],
      },
    ]),
  )
}

/** The notice's kind, `undefined` without one. */
const kind = computed(() => notice.value?.kind)

/** The opened file's name (`notes.mycel`): a .mycel file's title is its own. */
const fileName = computed(() => path.value?.split("/").pop() ?? title.value)

/** What the notice says. */
const message = computed(() => {
  const n = notice.value
  switch (n?.kind) {
    case "changed":
      return `${fileName.value} was changed by another program${n.saving ? ", so it wasn't saved" : ""}.`
    case "missing":
      return `${fileName.value} was deleted or moved. Saving writes it again.`
    case "error":
      return n.message
    default:
      return ""
  }
})
</script>

<template>
  <View class="border-b border-border bg-background">
    <View class="h-11 flex-row items-center gap-2 px-2">
      <MenuBar
        class="flex-row gap-0.5"
        titleClass="h-7 justify-center rounded-[7px] px-2.5 text-[13px] font-medium text-foreground hover:bg-foreground/6 aria-expanded:bg-accent"
        popupClass="min-w-[220px] rounded-[10px] border border-border bg-popover p-1 shadow-lg"
        itemClass="h-[26px] gap-2 rounded-md px-2 text-[13px] text-foreground hover:bg-accent focus:bg-accent active:bg-foreground/10 disabled:opacity-50"
        checkClass="w-3.5 text-[12px] text-foreground"
        shortcutClass="text-[11.5px] text-muted-foreground"
        separatorClass="mx-1 mb-[5px] mt-1 h-px bg-border"
      />
      <Text testID="title" class="flex-1 px-1 text-sm font-medium text-foreground">
        {{ title }}{{ dirty ? " •" : "" }}
      </Text>
      <Button
        testID="save"
        :disabled="!dirty && path !== null"
        class="rounded-md bg-primary px-3 py-1.5 disabled:opacity-50"
        @press="() => d.save()"
      >
        <Text class="text-sm text-primary-foreground">Save</Text>
      </Button>
    </View>
    <View v-if="notice" testID="notice" class="flex-row items-center gap-3 border-t border-border bg-muted px-3 py-2">
      <Text :class="['flex-1 text-sm', kind === 'error' ? 'text-destructive' : 'text-foreground']">
        {{ message }}
      </Text>
      <template v-if="kind === 'changed'">
        <Button class="rounded-md px-3 py-1 hover:bg-background" @press="d.reload">
          <Text class="text-sm text-foreground">Load theirs</Text>
        </Button>
        <Button class="rounded-md px-3 py-1 hover:bg-background" @press="() => d.save(true)">
          <Text class="text-sm text-foreground">Keep mine</Text>
        </Button>
      </template>
      <Button v-else class="rounded-md px-3 py-1 hover:bg-background" @press="d.dismiss">
        <Text class="text-sm text-foreground">OK</Text>
      </Button>
    </View>
  </View>
</template>
