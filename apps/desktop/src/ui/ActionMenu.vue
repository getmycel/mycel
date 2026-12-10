<script setup lang="ts">
// A menu its button opens, anchored to it (a page's ⋯ actions): `items` as
// data, `select` with the chosen id. Keyboard, typeahead, dismissal and
// submenus are `nsh/base`'s `Menu`; the trigger stays pressed while it is open.
import { Text, View } from "nsh"
import { Menu, MenuItem, MenuSeparator, Submenu } from "nsh/base"
import { computed, ref, watch } from "vue"
import Icon from "./Icon.vue"
import type { IconName } from "./icons"
import { menuRows } from "./menu"
import { POPUP_MOTION, WASH } from "./motion"
import { FOCUS, ICON_BUTTON_FRAME, MARKED, MENU_ITEM, MENU_LABEL, MENU_HEADING, MENU_SEPARATOR, MENU_SHORTCUT, POPUP, VARIANT_SURFACE, type IconTone, type Size } from "./styles"
import Tooltip from "./Tooltip.vue"
import type { MenuEntry } from "./types"

const props = withDefaults(
  defineProps<{
    items: readonly MenuEntry[]
    /** The trigger's accessible name and tooltip ("Page actions"). */
    label: string
    icon?: IconName
    size?: Size
    /** Layout classes for the trigger (how it shows: always, or only on its row's hover). */
    triggerClass?: string
    /** A label beside the icon, with a chevron: the trigger reads as a button naming what it switches (the workspace). */
    text?: string
    /** The icon's color: `disk` for what is on this device's disk. */
    iconTone?: IconTone
    /** The trigger is a sidebar row (`NavRow`'s look) labelled `text`, without a chevron: an action that opens a menu (Import…). */
    row?: boolean
    /** The keys act on it while the focus stays elsewhere (a bubble's buttons after Alt+F10): its ring shows. */
    marked?: boolean
    /** Bumped to open the menu from the keyboard (Enter on it in a bubble); 0 asks nothing. */
    openRequest?: number
    testID?: string
  }>(),
  { icon: "more", size: "md" },
)
const emit = defineEmits<{ select: [id: string] }>()

const open = ref(false)
watch(
  () => props.openRequest,
  (request) => {
    if (request) open.value = true
  },
)
const rows = computed(() => menuRows(props.items))
/** The trigger's icon (a default prop isn't narrowed in the template). */
const icon = computed<IconName>(() => props.icon ?? "more")

const trigger = computed(
  () =>
    (props.row
      ? `h-7 flex-row items-center gap-2 rounded-(--radius-sm) pl-1.5 pr-1 hover:bg-foreground/6 ${WASH} ${FOCUS}`
      : props.text
        ? `h-8 flex-row items-center gap-2 rounded-(--radius) px-2 ${VARIANT_SURFACE.ghost} ${FOCUS}`
        : `items-center justify-center ${ICON_BUTTON_FRAME[props.size ?? "md"]} ${VARIANT_SURFACE.ghost} ${FOCUS}`) +
    (open.value ? " bg-foreground/10" : "") +
    (props.marked ? ` ${MARKED}` : "") +
    (props.triggerClass && !open.value ? ` ${props.triggerClass}` : ""),
)
const popup = `${POPUP} ${POPUP_MOTION.base}`
</script>

<template>
  <Menu
    :open="open"
    :offset="4"
    :popupClass="popup"
    :popupStartingClass="POPUP_MOTION.starting"
    :popupEndingClass="POPUP_MOTION.ending"
    backdropClass="bg-foreground/30"
    @openChange="(e) => (open = e.open)"
  >
    <template #trigger>
      <View :testID="props.testID" :class="trigger" role="button" :accessibilityLabel="props.label" :accessibilityState="{ expanded: open }">
        <template #tooltip><Tooltip :text="props.label" /></template>
        <Icon :name="icon" :size="props.row ? 'sm' : props.size" :tone="props.iconTone ?? (open ? 'foreground' : 'muted-foreground')" />
        <Text v-if="props.text && props.row" class="min-w-0 flex-1 line-clamp-1 text-sm text-sidebar-foreground">{{ props.text }}</Text>
        <Text v-else-if="props.text" class="min-w-0 flex-1 line-clamp-1 text-sm font-semibold text-foreground">{{ props.text }}</Text>
        <Icon v-if="props.text && !props.row" name="chevron-down" size="sm" tone="muted-foreground" />
      </View>
    </template>
    <template v-for="row in rows" :key="row.key">
      <MenuSeparator v-if="row.kind === 'separator'" :class="MENU_SEPARATOR" />
      <Text v-else-if="row.kind === 'heading'" :class="MENU_HEADING">{{ row.label }}</Text>
      <Submenu v-else-if="row.kind === 'submenu'" :disabled="row.disabled" :offset="4">
        <template #trigger>
          <MenuItem :class="`group ${MENU_ITEM}`" :disabled="row.disabled" :closeOnSelect="false" :accessibilityLabel="row.label">
            <View class="w-3.5" />
            <Text :class="MENU_LABEL">{{ row.label }}</Text>
            <Icon name="chevron" size="sm" tone="muted-foreground" />
          </MenuItem>
        </template>
        <template #back>
          <MenuItem :class="`group ${MENU_ITEM}`" :closeOnSelect="false">
            <Text :class="MENU_LABEL">{{ row.label }}</Text>
          </MenuItem>
        </template>
        <template v-for="child in row.children" :key="child.key">
          <MenuSeparator v-if="child.kind === 'separator'" :class="MENU_SEPARATOR" />
          <Text v-else-if="child.kind === 'heading'" :class="MENU_HEADING">{{ child.label }}</Text>
          <MenuItem
            v-else
            :class="`group ${MENU_ITEM}`"
            :disabled="child.disabled"
            :destructive="child.danger"
            :checked="child.checked"
            indicatorClass="w-3.5 opacity-0 checked:opacity-100"
            :testID="`menu:${child.id}`"
            @select="emit('select', child.id)"
          >
            <template #indicator><Icon name="check" size="sm" tone="foreground" /></template>
            <Text :class="MENU_LABEL">{{ child.label }}</Text>
            <Text v-if="child.keys" :class="MENU_SHORTCUT">{{ child.keys }}</Text>
          </MenuItem>
        </template>
      </Submenu>
      <MenuItem
        v-else
        :class="`group ${MENU_ITEM}`"
        :disabled="row.disabled"
        :destructive="row.danger"
        :checked="row.checked"
        indicatorClass="w-3.5 opacity-0 checked:opacity-100"
        :testID="`menu:${row.id}`"
        @select="emit('select', row.id)"
      >
        <template #indicator><Icon name="check" size="sm" tone="foreground" /></template>
        <Text :class="MENU_LABEL">{{ row.label }}</Text>
        <Text v-if="row.keys" :class="MENU_SHORTCUT">{{ row.keys }}</Text>
      </MenuItem>
    </template>
  </Menu>
</template>
