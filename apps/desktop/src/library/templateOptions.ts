// The Template options form's model (main's `TemplateOptions.vue`,
// `default-template.ts` and the editor's `content.ts` and `slash.ts`
// helpers): the named parameters of a template's function as form fields, and
// the template's arguments after the form is saved. Pure data and functions,
// copied from the web app's packages (they run on the DOM there).
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import type { FunctionInfo, ParamDoc } from "../native/engine"

/** An argument of the template call, with the comments the source has around it. */
export interface TemplateArg {
  name?: string | null
  value: string
  comments?: string[]
  note?: string
}

/** The document's template header (the `template` doc attribute); the fields the form reads. */
export interface TemplateAttr {
  package: string
  items: string[]
  module?: string
  /** The template function. */
  name: string
  args: TemplateArg[]
  closure?: { param: string; at: number }
  class?: { pattern: string; show: string; at: number }
  /** The setup's `#set document(..)`: title, author, keywords, .. (core's `DocumentSet`). */
  document?: { args: TemplateArg[]; argsEnd?: string[]; at: number; multiline?: boolean }
  [other: string]: unknown
}

/** A parameter with what the form can say about it beyond its default. */
export interface OptionParam extends ParamDoc {
  /** One line on what it does. */
  docs?: string
  /** Typical values (Typst code), offered while typing. */
  suggestions?: readonly string[]
}

/** The markup inside `code` when it is one content block (`[My *title*]` becomes `My *title*`), else `undefined`. */
export function unwrapContent(code: string): string | undefined {
  const text = code.trim()
  if (!text.startsWith("[")) return undefined
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === "\\") {
      i++
      continue
    }
    if (c === "[") depth++
    else if (c === "]" && --depth === 0) return i === text.length - 1 ? text.slice(1, -1) : undefined
  }
  return undefined
}

/**
 * The title the header's `set document(title: ..)` gives `template`, as plain
 * text (core's `documentTitle`): a content block's markup without `*`, `_`,
 * `` ` `` and `\`, or a plain string. `undefined` for none or other code.
 */
export function documentTitle(template: TemplateAttr | null | undefined): string | undefined {
  const value = template?.document?.args.find((arg) => arg.name === "title")?.value
  if (typeof value !== "string") return undefined
  const plain = /^"([^"\\]*)"$/.exec(value.trim())?.[1]
  const text = (plain ?? unwrapContent(value)?.replace(/[*_`\\]/g, ""))?.trim()
  return text || undefined
}

/** `markup` as a content block, escaping brackets that don't pair up so it always parses (`a ] b` becomes `[a \] b]`). */
export function wrapContent(markup: string): string {
  const chars = [...markup]
  const unmatched = new Set<number>()
  const open: number[] = []
  // A backslash at the very end would escape the closing bracket.
  let dangling = false
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === "\\") {
      dangling = i === chars.length - 1
      i++
      continue
    }
    if (chars[i] === "[") open.push(i)
    else if (chars[i] === "]") {
      if (open.length) open.pop()
      else unmatched.add(i)
    }
  }
  for (const i of open) unmatched.add(i)
  const body = chars.map((c, i) => (unmatched.has(i) ? `\\${c}` : c)).join("")
  return `[${body}${dangling ? "\\" : ""}]`
}

/**
 * The arguments after the form saves: `form` holds the value of each parameter
 * it shows (empty when cleared). Arguments it doesn't show stay; the ones it
 * shows keep their place and comments with the new value, or go when cleared;
 * new ones come last, in form order.
 */
export function templateArgsFromForm(args: TemplateArg[], form: [name: string, value: string][]): TemplateArg[] {
  const values = new Map(form)
  const kept = args.flatMap((arg) => {
    if (!arg.name || !values.has(arg.name)) return [arg]
    const value = values.get(arg.name) ?? ""
    values.delete(arg.name)
    if (!value) return []
    return [value === arg.value ? arg : { ...arg, value }]
  })
  const added = [...values].filter(([, value]) => value).map(([name, value]) => ({ name, value }))
  return [...kept, ...added]
}

/** The template's header rule in short: `#show: ieee.with(..)`, or `#show: doc => ieee(..)` for a closure. */
export function templateShowLabel(template: TemplateAttr): string {
  const callee = template.module ? `${template.module}.${template.name}` : template.name
  if (template.class) return `#let (..) = ${callee}(..)`
  return template.closure ? `#show: ${template.closure.param} => ${callee}(..)` : `#show: ${callee}.with(..)`
}

/** How a field edits its value. */
export interface Field {
  name: string
  /** `text`: the markup inside a content block; `code`: any Typst code. */
  mode: "text" | "code"
  multiline: boolean
  /** The default as shown (without brackets for text fields). */
  shownDefault: string | null
  /** One line on what it does, when the template says. */
  docs?: string
  /** Typical values, offered while typing. */
  suggestions?: readonly string[]
}

/** The named parameters of `signature`: what the form shows (positional and variadic ones aren't options). */
export function namedParams(signature: FunctionInfo | undefined): (OptionParam & { name: string })[] {
  return (signature?.params ?? []).filter((p: OptionParam): p is OptionParam & { name: string } => p.kind === "named" && p.name !== null)
}

/**
 * The fields and their starting values for `template` and its function's
 * `signature`, decided once when the dialog opens so a field never changes
 * its mode while the user types. A field holds content (Typst markup) when
 * the current value is, or when nothing is set and the default is.
 */
export function formFor(template: TemplateAttr, signature: FunctionInfo | undefined): { fields: Field[]; values: Record<string, string> } {
  const current: Record<string, string> = {}
  for (const arg of template.args) if (arg.name) current[arg.name] = arg.value
  const values: Record<string, string> = {}
  const fields = namedParams(signature).map((p): Field => {
    const value = current[p.name]
    const defaultText = p.default === null ? undefined : unwrapContent(p.default)
    const text = value === undefined ? defaultText !== undefined : unwrapContent(value) !== undefined
    const display = value === undefined ? "" : text ? (unwrapContent(value) ?? "") : value
    values[p.name] = display
    return {
      name: p.name,
      mode: text ? "text" : "code",
      multiline: display.length > 60 || display.includes("\n"),
      shownDefault: text && defaultText !== undefined ? defaultText : p.default,
      docs: p.docs,
      suggestions: p.suggestions,
    }
  })
  return { fields, values }
}

/** The arguments after saving the form: text fields wrapped as content, empty ones left to the template's default. */
export function argsFromValues(template: TemplateAttr, fields: readonly Field[], values: Record<string, string>): TemplateArg[] {
  const form = fields.map((f): [string, string] => {
    const raw = (values[f.name] ?? "").trim()
    return [f.name, raw && f.mode === "text" ? wrapContent(raw) : raw]
  })
  return templateArgsFromForm(template.args, form)
}

// ---------------------------------------------------------------------------
// Mycel's default template (a document without a template of its own)
// ---------------------------------------------------------------------------

/** The document attribute holding the default template's arguments. */
export const DEFAULT_ARGS_ATTR = "defaultTemplateArgs"

const quoted = (names: string[]) => names.map((name) => JSON.stringify(name))
const TEXT_FONTS = quoted([
  "Inter",
  "Libertinus Serif",
  "New Computer Modern",
  "TeX Gyre Heros",
  "TeX Gyre Adventor",
  "TeX Gyre Termes",
  "TeX Gyre Pagella",
  "TeX Gyre Schola",
  "TeX Gyre Bonum",
])
const CODE_FONTS = quoted(["DejaVu Sans Mono", "TeX Gyre Cursor"])
const BOOLEAN = ["true", "false"]

/**
 * The default template's signature, written by hand because it isn't a package
 * the engine can inspect: keep it in sync with `apps/web/src/default-template.typ`.
 */
export const defaultTemplateSignature: FunctionInfo & { params: OptionParam[] } = {
  name: "mycel-default",
  docs: "Mycel's default page: looks like the editor.",
  params: [
    { name: "paper", kind: "named", default: '"a4"', docs: "Paper size.", suggestions: quoted(["a4", "a5", "us-letter", "us-legal"]) },
    { name: "text-size", kind: "named", default: "11pt", docs: "Body text size; the rest scales with it.", suggestions: ["10pt", "11pt", "12pt"] },
    { name: "font", kind: "named", default: '"Inter"', docs: "Body font.", suggestions: TEXT_FONTS },
    { name: "heading-font", kind: "named", default: "auto", docs: "Heading font; auto uses the body font.", suggestions: ["auto", ...TEXT_FONTS] },
    { name: "code-font", kind: "named", default: '"DejaVu Sans Mono"', docs: "Code font.", suggestions: CODE_FONTS },
    { name: "line-height", kind: "named", default: "1.55", docs: "Line height, in text sizes.", suggestions: ["1.3", "1.45", "1.55", "1.7"] },
    { name: "justify", kind: "named", default: "false", docs: "Justify paragraphs.", suggestions: BOOLEAN },
    { name: "page-numbers", kind: "named", default: "false", docs: "Number pages (PDF only).", suggestions: BOOLEAN },
    { name: "heading-numbering", kind: "named", default: "none", docs: "Number headings (PDF only).", suggestions: ["none", ...quoted(["1.", "1.1", "I.1", "A.1"])] },
    { name: "lang", kind: "named", default: '"en"', docs: "Text language.", suggestions: quoted(["en", "fi", "sv", "de", "fr", "es"]) },
    { name: "body", kind: "positional", default: null },
  ],
}

/** The default template as a template header, for the form. */
export function defaultTemplateAttr(args: TemplateArg[] | null | undefined): TemplateAttr {
  return { package: "", items: [], name: defaultTemplateSignature.name, args: args ?? [] }
}
