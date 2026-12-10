<script setup lang="ts">
// The application menu as a bar of menus in the window, for Windows and Linux
// (macOS shows it in its own menu bar, and this draws nothing there). It
// follows the menu the command registry sets (`src/shell/commands.ts`).
import { MenuBar } from "nsh/base"
import { POPUP_MOTION } from "./motion"
import { MENU_ITEM, MENU_SEPARATOR, POPUP } from "./styles"
</script>

<template>
  <MenuBar
    class="flex-row gap-0.5"
    titleClass="h-7 justify-center rounded-(--radius) px-2.5 text-sm font-medium text-foreground transition-colors duration-120 ease-out hover:bg-foreground/6 aria-expanded:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
    :popupClass="`${POPUP} ${POPUP_MOTION.base}`"
    :itemClass="`${MENU_ITEM} text-sm text-popover-foreground`"
    checkClass="w-3.5 text-xs text-popover-foreground"
    shortcutClass="text-xs text-muted-foreground"
    :separatorClass="MENU_SEPARATOR"
  />
</template>
