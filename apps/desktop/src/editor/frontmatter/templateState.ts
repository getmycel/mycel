// The template header of one editor's document, as the front matter, the
// Template options dialog and the block menu read it: the template, its
// package's functions (fetched when the package changes), whether the document
// lays itself out, and how arguments and setup lines are written back.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichEditorSession, RichNodeJSON } from "nsh/base"
import { computed, shallowRef } from "nsh-vue"
import { PAGE_ENGINE } from "../../pages/pages"
import { DEFAULT_ARGS_ATTR, defaultTemplateAttr, defaultTemplateSignature, type TemplateAttr } from "../../library/templateOptions"
import { definedFunctions, packageFunctions, type FunctionInfo } from "../../native/engine"
import { setDocAttr } from "./docAttr"
import { offeredFunctions, templateOf, templateWithArgs, templateWithDocument, templateWithSetup, type Setup } from "./template"

/** A package's functions, once per package for the app's life. */
const functionsOf = new Map<string, Promise<FunctionInfo[]>>()

function loadFunctions(spec: string): Promise<FunctionInfo[]> {
  let found = functionsOf.get(spec)
  if (!found) {
    found = packageFunctions(PAGE_ENGINE, spec).catch((error: unknown) => {
      // Offline, or not a package: try again next time.
      functionsOf.delete(spec)
      console.warn("couldn't read the functions of", spec, error)
      return []
    })
    functionsOf.set(spec, found)
  }
  return found
}

/** Whether a document without a template sets up its own layout (a `#set page` or a `#show:` rule of its own), so Mycel's default template stays out. */
export function ownsLayout(doc: RichNodeJSON): boolean {
  let imports = false
  let showsAll = false
  for (const block of doc.content ?? []) {
    if (block.type !== "rawTypst") continue
    const source = block.attrs?.source
    if (typeof source !== "string") continue
    if (/^[ \t]*#set[ \t]+page[ \t]*\(/m.test(source)) return true
    imports ||= /^[ \t]*#import\b/m.test(source)
    showsAll ||= /^[ \t]*#show[ \t]*:/m.test(source)
  }
  return imports && showsAll
}

export type TemplateState = ReturnType<typeof createTemplateState>

/** The template state of `editor`, following its document. */
export function createTemplateState(editor: RichEditorSession) {
  const template = shallowRef<TemplateAttr | null>(null)
  const defaultArgs = shallowRef<TemplateAttr["args"] | null>(null)
  const functions = shallowRef<readonly FunctionInfo[]>([])
  const layout = shallowRef(false)
  let loaded: string | undefined

  /** Reads the document again; the package's functions when its package changed. */
  function sync() {
    const doc = editor.getJSON()
    const next = templateOf(doc)
    // Compared by value: the document hands out a new object per read.
    if (JSON.stringify(next) !== JSON.stringify(template.value)) template.value = next
    const args = (doc.attrs?.[DEFAULT_ARGS_ATTR] as TemplateAttr["args"] | null | undefined) ?? null
    if (JSON.stringify(args) !== JSON.stringify(defaultArgs.value)) defaultArgs.value = args
    layout.value = !next && ownsLayout(doc)
    // A template the page defines (`#let conf(..) = ..`, no package): its
    // signature is in its own preamble, read again as the setup changes.
    if (next && !next.package) {
      loaded = undefined
      const own = definedFunctions(((next.preamble as string[] | undefined) ?? []).join("\n"))
      if (JSON.stringify(own) !== JSON.stringify(functions.value)) functions.value = own
      return
    }
    if (next?.package === loaded) return
    loaded = next?.package
    functions.value = []
    if (next?.package) {
      const spec = next.package
      void loadFunctions(spec).then((found) => {
        if (loaded === spec) functions.value = found
      })
    }
  }
  sync()
  editor.on("revision", sync)

  const signature = computed(() => functions.value.find((f) => f.name === template.value?.name))
  /** What the options form edits: the document's template, or Mycel's default one with the page's options. */
  const optionsTemplate = computed(() => template.value ?? defaultTemplateAttr(defaultArgs.value))
  const optionsSignature = computed(() => (template.value ? signature.value : defaultTemplateSignature))
  const offered = computed(() => (template.value ? offeredFunctions(template.value, functions.value) : []))

  /** Writes the template's arguments (without a template, the default one's). */
  function saveArgs(args: TemplateAttr["args"]) {
    if (template.value) setDocAttr(editor, "template", templateWithArgs(template.value, args))
    else setDocAttr(editor, DEFAULT_ARGS_ATTR, args.length ? args : null)
  }

  /** Writes the header's setup statements. */
  function saveSetup(setup: Setup) {
    if (template.value) setDocAttr(editor, "template", templateWithSetup(template.value, setup))
  }

  /** Writes the header's `#set document(..)` arguments. */
  function saveDocument(args: TemplateAttr["args"]) {
    if (template.value?.document) setDocAttr(editor, "template", templateWithDocument(template.value, args))
  }

  return { template, functions, offered, signature, optionsTemplate, optionsSignature, ownLayout: layout, saveArgs, saveSetup, saveDocument }
}
