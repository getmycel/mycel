<script setup lang="ts">
// Template options: a form for the named arguments of the document's template
// function (`#show: ieee.with(title: .., ..)`), made from the function's
// signature. Content options (`[My title]`) are edited as text with Typst
// markup, everything else as Typst code; an empty field means "use the
// template's default".
import { Scroll, Text, View } from "nsh"
import { computed, ref, watch } from "vue"
import { hideDialog, isDialogOpen } from "../dialogs/dialogs"
import Button from "../ui/Button.vue"
import Dialog from "../ui/Dialog.vue"
import TextField from "../ui/TextField.vue"
import { templateOptionsSource } from "./optionsSource"
import { argsFromValues, formFor, namedParams, templateShowLabel, type Field } from "./templateOptions"

const open = computed(() => isDialogOpen("options"))
const source = computed(() => templateOptionsSource())
const ownLayout = computed(() => source.value?.ownLayout() ?? false)
const template = computed(() => source.value?.template() ?? null)
const signature = computed(() => source.value?.signature())
const showLabel = computed(() => (template.value ? templateShowLabel(template.value) : ""))
const from = computed(() =>
  !template.value ? "(Mycel's default template)" : template.value.package ? `from ${template.value.package}` : "defined in this page",
)
const loading = computed(() => !signature.value)
const noOptions = computed(() => !!signature.value && namedParams(signature.value).length === 0)
const docs = computed(() => signature.value?.docs?.split("\n")[0] ?? "")

/** Decided when the dialog opens, so a field never changes its mode while the user types. */
const fields = ref<Field[]>([])
const values = ref<Record<string, string>>({})

watch(open, (now) => {
  const current = source.value
  if (!now || !current) return
  const form = formFor(current.template(), current.signature())
  fields.value = form.fields
  values.value = form.values
})

const setValue = (name: string, value: string) => (values.value = { ...values.value, [name]: value })
const hint = (f: Field) =>
  [f.docs ?? (f.mode === "text" ? "Text with Typst markup (*bold*, _emphasis_)." : ""), f.shownDefault ? `Default: ${f.shownDefault}` : ""].filter(Boolean).join(" ")

function save() {
  const current = source.value
  if (current) current.save(argsFromValues(current.template(), fields.value, values.value))
  hideDialog("options")
}
</script>

<template>
  <Dialog testID="options" :open="open" title="Template options" size="md" tall @update:open="(o) => !o && hideDialog('options')">
    <Scroll class="flex-1">
      <View class="gap-3 pr-3">
        <Text v-if="ownLayout" testID="options-own-layout" class="text-sm text-foreground">
          This document sets up its own layout with #show: or #set page in its body, so Mycel's default template isn't used and there are no options to set here. Edit those blocks to change the layout.
        </Text>
        <View v-else class="gap-3">
          <Text testID="options-template" class="font-mono text-xs text-muted-foreground">{{ `${showLabel} ${from}` }}</Text>
          <Text v-if="loading" class="text-sm text-muted-foreground">Loading the template's parameters…</Text>
          <Text v-else-if="noOptions" class="text-sm text-foreground">This template has no named options.</Text>
          <Text v-if="docs" testID="options-docs" class="text-sm text-muted-foreground">{{ docs }}</Text>
          <View v-for="f in fields" :key="f.name" :testID="`option:${f.name}`" class="gap-1 border-t border-border pt-3">
            <TextField
              :testID="`option-input:${f.name}`"
              :label="f.name"
              :modelValue="values[f.name] ?? ''"
              :help="hint(f)"
              :multiline="f.multiline"
              :placeholder="f.mode === 'code' ? (f.shownDefault ?? undefined) : undefined"
              returnKeyType="done"
              @update:modelValue="(v) => setValue(f.name, v)"
            />
            <View v-if="f.suggestions?.length" class="flex-row flex-wrap gap-1">
              <Button
                v-for="s in (f.suggestions ?? []).slice(0, 6)"
                :key="s"
                :testID="`option-suggest:${f.name}:${s}`"
                :label="s"
                variant="ghost"
                size="sm"
                @press="() => setValue(f.name, s)"
              />
            </View>
          </View>
          <Text v-if="fields.length" class="text-xs text-muted-foreground">Leave a field empty for the template's default.</Text>
        </View>
      </View>
    </Scroll>
    <template #footer>
      <Button testID="options-cancel" :label="ownLayout ? 'Close' : 'Cancel'" variant="outline" @press="() => hideDialog('options')" />
      <Button v-if="!ownLayout" testID="options-save" label="Save options" variant="primary" @press="save" />
    </template>
  </Dialog>
</template>
