<script setup lang="ts">
// Commands for the thing under the pointer: the secondary button on it, a held
// finger, Shift+F10 or the Menu key open `items` at the pointer. The default
// slot is that thing. It is never the only way to a command.
import { Text, View } from "nsh"
import { ContextMenu as BaseContextMenu, MenuItem, MenuSeparator } from "nsh/base"
import { computed } from "vue"
import Icon from "./Icon.vue"
import { menuRows } from "./menu"
import { POPUP_MOTION } from "./motion"
import { MENU_HEADING, MENU_ITEM, MENU_LABEL, MENU_SEPARATOR, MENU_SHORTCUT, POPUP } from "./styles"
import type { MenuEntry } from "./types"

const props = defineProps<{ items: readonly MenuEntry[]; disabled?: boolean }>()
const emit = defineEmits<{ select: [id: string] }>()

/** One level: a context menu's submenus are flattened into sections. */
const rows = computed(() => menuRows(props.items).flatMap((row) => (row.kind === "submenu" ? row.children : [row])))
const popup = `${POPUP} ${POPUP_MOTION.base}`
</script>

<template>
  <BaseContextMenu
    :disabled="props.disabled"
    :popupClass="popup"
    :popupStartingClass="POPUP_MOTION.starting"
    :popupEndingClass="POPUP_MOTION.ending"
    backdropClass="bg-foreground/30"
  >
    <template #trigger>
      <View class="flex-1">
        <slot />
      </View>
    </template>
    <template v-for="row in rows" :key="row.key">
      <MenuSeparator v-if="row.kind === 'separator'" :class="MENU_SEPARATOR" />
      <Text v-else-if="row.kind === 'heading'" :class="MENU_HEADING">{{ row.label }}</Text>
      <MenuItem
        v-else
        :class="`group ${MENU_ITEM}`"
        :disabled="row.disabled"
        :destructive="row.danger"
        :checked="row.checked"
        indicatorClass="w-3.5 opacity-0 checked:opacity-100"
        @select="emit('select', row.id)"
      >
        <template #indicator><Icon name="check" size="sm" tone="foreground" /></template>
        <Text :class="MENU_LABEL">{{ row.label }}</Text>
        <Text v-if="row.keys" :class="MENU_SHORTCUT">{{ row.keys }}</Text>
      </MenuItem>
    </template>
  </BaseContextMenu>
</template>
