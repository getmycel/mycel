<script setup lang="ts">
// The toasts at the top of the window, over everything: one card each, the
// newest nearest the edge. A press (or Escape over the stack) dismisses one;
// the timers wait while the pointer is on the stack. An error is drawn in the
// danger colour and said first by screen readers (the `alert` role).
import { Overlay, Text, View } from "nsh"
import { Toast, ToastStack as BaseStack } from "nsh/base"
import { computed } from "vue"
import { dismissNewest, dismissToast, pauseToasts, toastValue, visibleToasts } from "./toasts"

const toasts = computed(() => visibleToasts().map((t) => ({ id: t.id, status: t.status, ...toastValue(t) })))
const any = computed(() => toasts.value.length > 0)
</script>

<template>
  <!-- The overlay spans the top of the window; only the cards take presses, so the header beside them still works. -->
  <Overlay v-if="any" class="pointer-events-none inset-x-0 top-0 items-center p-3">
    <BaseStack testID="toasts" placement="topCenter" class="pointer-events-auto w-96 max-w-full" @expandedChange="(e) => pauseToasts(e.expanded)" @cancel="dismissNewest">
      <Toast
        v-for="t in toasts"
        :key="t.id"
        :testID="`toast:${t.id}`"
        :transitionStatus="t.status"
        :accessibilityLabel="t.text"
        :class="`rounded-(--radius-lg) border px-4 py-2.5 shadow-lg transition-all duration-240 ease-out motion-reduce:transition-none ${t.error ? 'border-destructive/60 bg-card' : 'border-border bg-card'}`"
        startingClass="opacity-0 -translate-y-2"
        endingClass="opacity-0 scale-95"
        swipeDirection="up"
        @dismissRequest="() => dismissToast(t.id)"
      >
        <!-- A tap dismisses it (a swipe up or Escape too). -->
        <View :testID="`toast-text:${t.id}`" role="button" focusable accessibilityDescription="Press to dismiss" @press="() => dismissToast(t.id)">
          <Text :class="`text-sm ${t.error ? 'text-destructive' : 'text-card-foreground'}`">{{ t.text }}</Text>
        </View>
      </Toast>
    </BaseStack>
  </Overlay>
</template>
