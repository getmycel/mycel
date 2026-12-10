<script setup lang="ts">
// "Insert image": the page's own pictures as thumbnails to choose from (arrows
// move over them), plus "Upload new…" for more. Insert answers with the chosen
// picture; Escape and Cancel answer with nothing.
// (`apps/web/src/components/editor/ImagePicker.vue`.)
import { Scroll } from "nsh"
import { computed, ref, watch } from "vue"
import Button from "../../ui/Button.vue"
import Dialog from "../../ui/Dialog.vue"
import RadioList from "../../ui/RadioList.vue"
import { answerImage, currentImageAsk } from "./imagePicker"

const ask = computed(() => currentImageAsk())
const open = computed(() => ask.value !== undefined)
const options = computed(() => (ask.value?.images ?? []).map((i) => ({ value: i.path, label: i.path.replace(/^assets\//, ""), thumbnail: { src: i.url ?? null } })))
const chosen = ref("")

/** Each new question starts on its first picture. */
watch(ask, (now) => {
  chosen.value = now?.images[0]?.path ?? ""
})
</script>

<template>
  <Dialog testID="image-picker" :open="open" title="Insert image" description="Images already stored with this page." size="md" @update:open="(o) => !o && answerImage(null)">
    <Scroll class="max-h-[380px]">
      <RadioList testID="image-choice" accessibilityLabel="Image" columns :options="options" :modelValue="chosen" @update:modelValue="(v) => (chosen = v)" />
    </Scroll>
    <template #footer>
      <Button testID="image-cancel" label="Cancel" variant="outline" @press="() => answerImage(null)" />
      <Button testID="image-upload" label="Upload new…" variant="outline" @press="() => answerImage('upload')" />
      <Button testID="image-insert" label="Insert" variant="primary" :disabled="!chosen" @press="() => answerImage([chosen])" />
    </template>
  </Dialog>
</template>
