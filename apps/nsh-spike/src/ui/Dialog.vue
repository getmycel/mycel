<script setup lang="ts">
// A short form or decision in a dialog: a title, what it is about, the form
// (default slot) and the footer's buttons (`footer` slot: Cancel first, the
// primary action last, named with its verb). Escape, Cancel and a press
// outside close it through `open`. A destructive confirmation is
// `AlertDialog.show`, not this.
import { Text, View, platform, reduceMotion, type ViewRef } from "nsh"
import { Dialog as BaseDialog } from "nsh/base"
import { computed, ref } from "vue"

const props = defineProps<{ title: string; description?: string; open: boolean; testID?: string }>()
const emit = defineEmits<{ "update:open": [open: boolean] }>()

/** The desktops don't dim the window behind a dialog: its border and shadow set it apart. */
const backdrop = platform.desktop ? "bg-transparent" : "bg-foreground/40"
const animation = computed(() => (reduceMotion() ? "none" : "fade"))

/**
 * The keyboard focus moves into the dialog once it has come in (on its body, the
 * first stop; Tab goes on to its fields), so Escape and Tab act on it, not on
 * what is behind it.
 */
const body = ref<ViewRef>()
const focusBody = () => body.value?.focus()
</script>

<template>
  <BaseDialog
    :testID="props.testID"
    :open="props.open"
    :animation="animation"
    :accessibilityLabel="props.title"
    :accessibilityDescription="props.description"
    :backdropClass="backdrop"
    class="m-auto w-[420px] max-w-full gap-4 rounded-(--radius-lg) border border-border bg-popover p-5 shadow-lg"
    @openChange="(e) => emit('update:open', e.open)"
    @open="focusBody"
  >
    <View ref="body" focusable class="gap-1.5 rounded-(--radius-sm) focus-visible:ring-2 focus-visible:ring-ring">
      <Text role="header" class="text-base font-semibold text-popover-foreground">{{ props.title }}</Text>
      <Text v-if="props.description" class="text-sm text-muted-foreground">{{ props.description }}</Text>
    </View>
    <slot />
    <View class="flex-row justify-end gap-2">
      <slot name="footer" />
    </View>
  </BaseDialog>
</template>
