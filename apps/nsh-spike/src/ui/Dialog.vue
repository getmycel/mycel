<script setup lang="ts">
// A short form or decision in a dialog: a title, what it is about, the form
// (default slot) and the footer's buttons (`footer` slot: Cancel first, the
// primary action last, named with its verb). Escape, Cancel and a press
// outside close it through `open`. A destructive confirmation is
// `AlertDialog.show`, not this.
//
// `size` is its width (sm a question, md a form, lg and xl a workbench with
// tabs or a gallery); `tall` gives it one fixed height whatever its content
// (a dialog with tabs keeps its frame when the tab changes). `bare` draws no
// header or footer and sits near the top: the command palette.
import { Text, View, platform, reduceMotion, type ViewRef } from "nsh"
import { Dialog as BaseDialog } from "nsh/base"
import { computed, ref } from "vue"

const props = withDefaults(
  defineProps<{
    title: string
    description?: string
    open: boolean
    size?: "sm" | "md" | "lg" | "xl"
    tall?: boolean
    bare?: boolean
    testID?: string
  }>(),
  { size: "sm" },
)
const emit = defineEmits<{ "update:open": [open: boolean] }>()

/** The desktops don't dim the window behind a dialog: its border and shadow set it apart. */
const backdrop = platform.desktop ? "bg-transparent" : "bg-foreground/40"
const animation = computed(() => (reduceMotion() ? "none" : "fade"))

const WIDTH = { sm: "w-[420px]", md: "w-[560px]", lg: "w-[720px]", xl: "w-[960px]" } as const
const frame = computed(
  () =>
    `${props.bare ? "mx-auto mt-24 mb-auto" : "m-auto"} ${WIDTH[props.size ?? "sm"]} max-w-full max-h-full rounded-(--radius-lg) border border-border bg-popover shadow-lg ` +
    (props.bare ? "overflow-hidden" : "gap-4 p-5") +
    (props.tall ? " h-[640px]" : ""),
)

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
    :class="frame"
    @openChange="(e) => emit('update:open', e.open)"
    @open="props.bare ? undefined : focusBody()"
  >
    <template v-if="props.bare"><slot /></template>
    <template v-else>
      <!-- The ring sits outside the title's text (padding, cancelled by the margin), so the text keeps the dialog's edge. -->
      <View ref="body" focusable class="-mx-1.5 -my-1 gap-1.5 rounded-(--radius-sm) px-1.5 py-1 focus-visible:ring-2 focus-visible:ring-ring">
        <Text role="header" class="text-base font-semibold text-popover-foreground">{{ props.title }}</Text>
        <Text v-if="props.description" class="text-sm text-muted-foreground">{{ props.description }}</Text>
      </View>
      <View :class="props.tall ? 'min-h-0 flex-1' : ''"><slot /></View>
      <View class="flex-row justify-end gap-2">
        <slot name="footer" />
      </View>
    </template>
  </BaseDialog>
</template>
