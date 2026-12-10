<script setup lang="ts">
// The link at the caret (main's link bubble): its address, Open, Edit and
// Remove; or, while editing, the address field with Save and Cancel. Enter
// saves, an empty address removes the link. Alt+F10 in the editor puts the
// keys on Open, Edit and Remove (`toolbarKeys.ts`): `marked` is the one.
import { Text, View } from "nsh"
import { ref, watch } from "vue"
import Button from "../ui/Button.vue"
import IconButton from "../ui/IconButton.vue"
import TextField from "../ui/TextField.vue"
import { LINK_BUTTONS } from "./format"

const props = defineProps<{
  href: string | null
  editing: boolean
  /** What to show instead of the address (a page link shows its page's title). */
  label?: string
  /** The button the keys are on (`LINK_BUTTONS` order), `null` while they are the text's. */
  marked?: number | null
}>()
const emit = defineEmits<{ open: []; edit: []; remove: []; save: [href: string]; cancel: [] }>()

const draft = ref("")
watch(
  () => props.editing,
  (editing) => {
    if (editing) draft.value = props.href ?? ""
  },
  { immediate: true },
)
</script>

<template>
  <View testID="link-bubble" class="min-w-72 flex-row items-center gap-1 rounded-(--radius-lg) border border-border bg-popover p-1 shadow-lg">
    <template v-if="props.editing">
      <View class="flex-1">
        <TextField v-model="draft" label="Link address" placeholder="example.com" testID="link:address" returnKeyType="done" @submit="emit('save', draft)" />
      </View>
      <Button testID="link:save" label="Save" variant="primary" size="sm" @press="emit('save', draft)" />
      <Button testID="link:cancel" label="Cancel" variant="ghost" size="sm" @press="emit('cancel')" />
    </template>
    <template v-else>
      <Text class="max-w-64 flex-1 px-2 text-xs text-muted-foreground line-clamp-1">{{ props.label ?? props.href }}</Text>
      <IconButton testID="link:open" icon="external" label="Open link" size="sm" :marked="props.marked === LINK_BUTTONS.indexOf('open')" @press="emit('open')" />
      <IconButton testID="link:edit" icon="edit" label="Edit link" shortcut="mod+k" size="sm" :marked="props.marked === LINK_BUTTONS.indexOf('edit')" @press="emit('edit')" />
      <IconButton testID="link:remove" icon="unlink" label="Remove link" size="sm" :marked="props.marked === LINK_BUTTONS.indexOf('remove')" @press="emit('remove')" />
    </template>
  </View>
</template>
