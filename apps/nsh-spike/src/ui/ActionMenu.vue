<script setup lang="ts">
// A menu its button opens, anchored to it (a page's ⋯ actions): `items` as
// data, `select` with the chosen id. Keyboard, typeahead, dismissal and
// submenus are `nsh/base`'s `Menu`; the trigger stays pressed while it is open.
import { Text, View } from "nsh"
import { Menu, MenuItem, MenuSeparator, Submenu } from "nsh/base"
import { computed, ref } from "vue"
import Icon from "./Icon.vue"
import type { IconName } from "./icons"
import { menuRows } from "./menu"
import { POPUP_MOTION } from "./motion"
import { FOCUS, ICON_BUTTON_FRAME, MENU_ITEM, MENU_LABEL, MENU_SEPARATOR, MENU_SHORTCUT, POPUP, VARIANT_SURFACE, type Size } from "./styles"
import Tooltip from "./Tooltip.vue"
import type { MenuEntry } from "./types"

const props = withDefaults(
  defineProps<{
    items: readonly MenuEntry[]
    /** The trigger's accessible name and tooltip ("Page actions"). */
    label: string
    icon?: IconName
    size?: Size
    testID?: string
  }>(),
  { icon: "more", size: "md" },
)
const emit = defineEmits<{ select: [id: string] }>()

const open = ref(false)
const rows = computed(() => menuRows(props.items))
/** The trigger's icon (a default prop isn't narrowed in the template). */
const icon = computed<IconName>(() => props.icon ?? "more")

const trigger = computed(
  () =>
    `items-center justify-center ${ICON_BUTTON_FRAME[props.size ?? "md"]} ${VARIANT_SURFACE.ghost} ${FOCUS}` +
    (open.value ? " bg-foreground/10" : ""),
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
        <Icon :name="icon" :size="props.size" :tone="open ? 'foreground' : 'muted-foreground'" />
      </View>
    </template>
    <template v-for="row in rows" :key="row.key">
      <MenuSeparator v-if="row.kind === 'separator'" :class="MENU_SEPARATOR" />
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
