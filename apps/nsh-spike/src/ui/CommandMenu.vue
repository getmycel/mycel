<script setup lang="ts">
// A search field over a list of commands (or pages): the command palette's
// body. The caller owns the query and filters (`items` is what matches), so a
// search can mean "every word" as main's palette does. Arrows move, Return
// chooses, Escape clears the query and then cancels. Rows show the label, a
// detail in muted text (a page's folders) and the shortcut.
import { Text, View } from "nsh"
import { Command } from "nsh/base"
import { computed } from "vue"
import Icon from "./Icon.vue"
import { WASH } from "./motion"
import { MENU_SEPARATOR } from "./styles"
import type { CommandMenuItem } from "./types"

const props = defineProps<{
  items: readonly CommandMenuItem[]
  query: string
  placeholder: string
  accessibilityLabel: string
  /** What shows while nothing matches. */
  emptyText: string
  testID?: string
}>()
const emit = defineEmits<{ "update:query": [query: string]; select: [id: string]; cancel: [] }>()

const rows = computed(() =>
  props.items.map((item) => ({
    id: item.id,
    label: item.label,
    group: item.group,
    shortcut: item.shortcut,
    disabled: item.disabled,
  })),
)
const details = computed(() => new Map(props.items.map((item) => [item.id, item.detail ?? ""])))
</script>

<template>
  <Command
    :testID="props.testID"
    :items="rows"
    :query="props.query"
    :filterable="false"
    autoFocus
    :placeholder="props.placeholder"
    :accessibilityLabel="props.accessibilityLabel"
    :searchAccessibilityLabel="props.accessibilityLabel"
    class="max-h-[480px] w-full"
    searchBarClass="flex-row items-center gap-2 border-b border-border px-4"
    searchClass="h-11 flex-1 text-sm text-foreground placeholder:text-muted-foreground"
    listClass="max-h-[400px] p-1"
    groupClass="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground"
    :separatorClass="MENU_SEPARATOR"
    :itemClass="`group h-8 flex-row items-center rounded-(--radius-sm) px-3 ${WASH} hover:bg-accent focus:bg-accent disabled:opacity-50`"
    @queryChange="(e) => emit('update:query', e.query)"
    @select="(e) => emit('select', e.id)"
    @cancel="emit('cancel')"
  >
    <template #searchPrefix><Icon name="search" tone="muted-foreground" /></template>
    <template #empty><Text class="px-3 py-4 text-sm text-muted-foreground">{{ props.emptyText }}</Text></template>
    <template #renderItem="entry">
      <View class="flex-1 flex-row items-center gap-3">
        <Text class="min-w-0 flex-1 text-sm text-popover-foreground">{{ entry.label }}</Text>
        <Text v-if="details.get(entry.id)" class="text-xs text-muted-foreground">{{ details.get(entry.id) }}</Text>
        <Text v-if="entry.shortcutLabel" class="text-xs text-muted-foreground">{{ entry.shortcutLabel }}</Text>
      </View>
    </template>
  </Command>
</template>
