<script setup lang="ts">
// The front matter above the document: the template line ("Template", its name
// and where it comes from, with a "Template options" opener for the options
// dialog), the setup statements around the template call as code, and the
// template arguments the page sets (title, author, abstract, …) as fields,
// content ones as rich text. Templates build their title page from these.
// (`apps/web/src/components/editor/FrontMatter.vue`.)
import { Text, View } from "nsh"
import { computed, ref } from "vue"
import Button from "../../ui/Button.vue"
import type { TemplateAttr } from "../../library/templateOptions"
import ContentField from "./ContentField.vue"
import FieldEdit from "./FieldEdit.vue"
import { argKind, packageLabel, paramLabel, stringValue, templateCallee, templateSetup, typstString, type Setup } from "./template"

const props = defineProps<{ template: TemplateAttr }>()
const emit = defineEmits<{
  save: [args: TemplateAttr["args"]]
  saveSetup: [setup: Setup]
  saveDocument: [args: TemplateAttr["args"]]
  openOptions: []
}>()

const callee = computed(() => templateCallee(props.template))
/** What the `#show:` rule applies: the template, or a class's `doc`. */
const showName = computed(() => props.template.class?.show ?? callee.value)

/** Whose arguments a field edits: the template call's, or the setup's `#set document(..)`. */
type Owner = "template" | "document"

/** The named arguments in `args`, with how each is edited. */
function fieldsOf(owner: Owner, args: TemplateAttr["args"]) {
  return args.flatMap((arg, index) => {
    if (!arg.name) return []
    const kind = argKind(arg.value)
    return [{ owner, index, name: arg.name, value: arg.value, kind, label: paramLabel(arg.name), multiline: kind === "code" && arg.value.includes("\n") }]
  })
}
/** The named arguments the header sets. */
const fields = computed(() => fieldsOf("template", props.template.args))
/** The document's metadata (Typst's `#set document(title: [..], ..)`), which `title()` and templates read. */
const documentFields = computed(() => fieldsOf("document", props.template.document?.args ?? []))
/** Both, each group headed when there are two. */
const allFields = computed(() => {
  const groups = documentFields.value.length ? [documentFields.value, fields.value] : [fields.value]
  return groups.flatMap((group) =>
    group.map((field, i) => ({ ...field, heading: groups.length > 1 && i === 0 ? (field.owner === "document" ? "Document" : "Template") : "" })),
  )
})

function change(owner: Owner, index: number, value: string) {
  const args = owner === "template" ? props.template.args : (props.template.document?.args ?? [])
  const arg = args[index]
  if (!arg || arg.value === value) return
  const next = args.map((a, i) => (i === index ? { ...a, value } : a))
  if (owner === "template") emit("save", next)
  else emit("saveDocument", next)
}
const changeString = (owner: Owner, index: number, text: string) => change(owner, index, typstString(text))
/** An empty field would leave `name: ,` behind; the options dialog removes arguments. */
const changeCode = (owner: Owner, index: number, value: string) => value.trim() && change(owner, index, value.trim())

/** The setup statements: before the import (rare), between it and a class's `#let (..) = documentclass(..)`, and before the `#show:`. */
const setup = computed(() => {
  const parts = templateSetup(props.template)
  return {
    before: parts.before.join("\n"),
    between: parts.between.join("\n"),
    after: parts.after.join("\n"),
    count: [...parts.before, ...parts.between, ...parts.after].filter((line) => line.trim()).length,
  }
})
const setupOpen = ref(false)

function changeSetup(part: keyof Setup, text: string) {
  const lines = (value: string) => (value ? value.split("\n") : [])
  const value = (name: keyof Setup) => lines(part === name ? text.replace(/\s+$/, "") : setup.value[name])
  emit("saveSetup", { before: value("before"), between: value("between"), after: value("after") })
}
</script>

<template>
  <View testID="front-matter" class="gap-4 border-b border-border px-10 py-4">
    <View class="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <View class="min-w-0 flex-row flex-wrap items-baseline gap-x-2">
        <Text class="text-sm text-muted-foreground">Template</Text>
        <Text testID="front-template-name" class="text-sm font-semibold text-foreground">{{ paramLabel(props.template.name) }}</Text>
        <Text class="text-sm text-muted-foreground">{{ packageLabel(props.template.package) }}</Text>
      </View>
      <View class="flex-row gap-1">
        <Button
          v-if="setup.count"
          testID="front-setup-toggle"
          :label="`Setup (${setup.count} ${setup.count === 1 ? 'line' : 'lines'})`"
          variant="ghost"
          size="sm"
          :expanded="setupOpen"
          @press="() => (setupOpen = !setupOpen)"
        />
        <Button testID="front-options" label="Template options" variant="ghost" size="sm" @press="() => emit('openOptions')" />
      </View>
    </View>
    <View v-if="setup.count && setupOpen" testID="front-setup" class="gap-3">
      <FieldEdit v-if="setup.before" label="Before the template's import" mode="code" :value="setup.before" @change="(v) => changeSetup('before', v)" />
      <FieldEdit v-if="setup.between" :label="`Before #let (..) = ${callee}(..)`" mode="code" :value="setup.between" @change="(v) => changeSetup('between', v)" />
      <FieldEdit :label="`Before #show: ${showName}`" mode="code" :value="setup.after" @change="(v) => changeSetup('after', v)" />
    </View>
    <View
      v-for="field in allFields"
      :key="`${field.owner}:${field.name}`"
      :testID="field.owner === 'document' ? `front-document:${field.name}` : `front-field:${field.name}`"
      class="gap-1.5"
    >
      <Text v-if="field.heading" :testID="`front-group:${field.owner}`" class="pt-1 text-xs font-semibold uppercase text-muted-foreground">{{ field.heading }}</Text>
      <template v-if="field.kind === 'content'">
        <Text class="text-sm font-medium text-foreground">{{ field.label }}</Text>
        <ContentField :value="field.value" :label="field.label" @change="(v) => change(field.owner, field.index, v)" />
      </template>
      <FieldEdit
        v-else-if="field.kind === 'string'"
        :label="field.label"
        mode="text"
        :value="stringValue(field.value) ?? ''"
        @change="(v) => changeString(field.owner, field.index, v)"
      />
      <FieldEdit
        v-else
        :label="field.label"
        :mode="field.multiline ? 'code' : 'text'"
        :value="field.value"
        @change="(v) => changeCode(field.owner, field.index, v)"
      />
    </View>
  </View>
</template>
