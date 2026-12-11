// The document's template header (the `template` doc attribute) and what the
// editor does with it: which functions its package offers, where setup lines
// go, how its arguments are written back. Pure functions, copied from
// `core/packages/editor/src/slash.ts` and `front-matter.ts`.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { RichNodeJSON } from "nsh/base"
import type { FunctionInfo } from "../../native/engine"
import { unwrapContent, type TemplateAttr } from "../../library/templateOptions"

/** The setup lines the header keeps around the template's import (`TemplateAttr` has them as extra keys). */
export interface Setup {
  /** Before the template's import (rare). */
  before: string[]
  /** Between it and a class's `#let (..) = documentclass(..)` (empty without a class). */
  between: string[]
  /** Before the `#show:`. */
  after: string[]
}

/** `template`'s setup lines, split where the import and a class's `#let` go. */
export function templateSetup(template: TemplateAttr): Setup {
  const preamble = (template.preamble as string[] | undefined) ?? []
  const importAt = Math.min((template.importAt as number | undefined) ?? 0, preamble.length)
  const classAt = template.class ? Math.min(Math.max(template.class.at, importAt), preamble.length) : importAt
  return { before: preamble.slice(0, importAt), between: preamble.slice(importAt, classAt), after: preamble.slice(classAt) }
}

/** `template` with new setup lines, the import and a class's `#let` kept between the same parts. */
export function templateWithSetup(template: TemplateAttr, setup: Setup): TemplateAttr {
  const importAt = setup.before.length
  const next: TemplateAttr = { ...template, preamble: [...setup.before, ...setup.between, ...setup.after], importAt }
  if (template.class) next.class = { ...template.class, at: importAt + setup.between.length }
  // The metadata stays where it was, or last when the setup got shorter.
  const length = (next.preamble as string[]).length
  if (template.document && template.document.at > length) next.document = { ...template.document, at: length }
  return next
}

/** `template` with new `#set document(..)` arguments. */
export function templateWithDocument(template: TemplateAttr, args: TemplateAttr["args"]): TemplateAttr {
  return template.document ? { ...template, document: { ...template.document, args } } : template
}

/**
 * `template` with new `args`. For a closure show rule, the body keeps its
 * place: after the same positional arguments, or last if it was last.
 */
export function templateWithArgs(template: TemplateAttr, args: TemplateAttr["args"]): TemplateAttr {
  const closure = template.closure
  if (!closure) return { ...template, args }
  const old = template.args
  let at = args.length
  if (closure.at < old.length) {
    let positional = old.slice(0, closure.at).filter((arg) => !arg.name).length
    at = 0
    while (positional > 0 && at < args.length) if (!args[at++]?.name) positional--
  }
  return { ...template, args, closure: { ...closure, at } }
}

/** What a `#show:` rule or a call names to reach the template function: `ieee`, or `t.ieee` through a module. */
export function templateCallee(template: Pick<TemplateAttr, "module" | "name">, name = template.name): string {
  return template.module ? `${template.module}.${name}` : name
}

/**
 * `template` with `name` added to its imports, or `undefined` when it is
 * imported already (by name or by a `*` import).
 */
export function templateWithImport(template: TemplateAttr, name: string): TemplateAttr | undefined {
  // A module import reaches every function already (`t.name`).
  if (template.module) return undefined
  if (template.items.includes("*") || template.items.includes(name)) return undefined
  // No items means the header imports just the template function.
  const items = template.items.length ? template.items : [template.name]
  if (items.includes(name)) return undefined
  return { ...template, items: [...items, name] }
}

/** The `template` attribute of a document (`null` without one). */
export function templateOf(doc: RichNodeJSON): TemplateAttr | null {
  const found = doc.attrs?.template
  return found && typeof found === "object" ? (found as TemplateAttr) : null
}

/**
 * The template package's own functions, but not the template function itself,
 * `_private` names, or what it passes on from other packages (a template
 * importing fontawesome with `*` would list every icon).
 */
export function offeredFunctions(template: TemplateAttr, functions: readonly FunctionInfo[]): FunctionInfo[] {
  return functions.filter((f) => f.name !== template.name && !f.name.startsWith("_") && !f.reexported)
}

/** `Page count` for `page-count`. */
export function paramLabel(name: string): string {
  const words = name.replace(/[-_]+/g, " ").trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The text of a Typst string literal, or `undefined` when `code` isn't one. */
export function stringValue(code: string): string | undefined {
  const match = /^"((?:[^"\\]|\\.)*)"$/s.exec(code.trim())
  if (!match) return undefined
  return match[1]!.replace(/\\(u\{[0-9a-fA-F]+\}|.)/g, (_, esc: string) => {
    if (esc.startsWith("u{")) return String.fromCodePoint(parseInt(esc.slice(2, -1), 16))
    return ({ n: "\n", t: "\t", r: "\r" } as Record<string, string>)[esc] ?? esc
  })
}

/** `text` as a Typst string literal. */
export function typstString(text: string): string {
  return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t")}"`
}

/** How a template argument's value is edited: content (`[...]`) as rich text, a plain string as a text field, anything else as code. */
export type ArgKind = "content" | "string" | "code"

export function argKind(value: string): ArgKind {
  if (unwrapContent(value) !== undefined) return "content"
  return stringValue(value) !== undefined ? "string" : "code"
}

/** `"Where it came from"`: `@preview/charged-ieee:0.1.4` as "charged-ieee 0.1.4". */
export function packageLabel(spec: string): string {
  // A template the page defines in its own setup (`#let conf(..) = ..`).
  if (!spec) return "Defined in this page"
  const match = /^@([^/]+)\/([^:]+):(.+)$/.exec(spec)
  if (!match) return spec
  const [, namespace, name, version] = match
  return `${name} ${version}${namespace === "local" ? " · My templates" : ""}`
}
