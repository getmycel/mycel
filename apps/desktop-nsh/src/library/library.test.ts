// The Template options form's model, the library's validation and the
// gallery's helpers, as plain functions.
import { expect, test } from "nsh/test"
import type { FunctionInfo } from "../native/engine"
import { PLUGIN_SPEC } from "./library"
import { templateFiles, templateTitle } from "./newFromTemplate"
import { argsFromValues, defaultTemplateAttr, defaultTemplateSignature, formFor, templateArgsFromForm, templateShowLabel, unwrapContent, wrapContent, type TemplateAttr } from "./templateOptions"

const signature = {
  name: "ieee",
  params: [
    { name: "title", kind: "named", default: "[Untitled]" },
    { name: "paper-size", kind: "named", default: '"a4"' },
    { name: "body", kind: "positional", default: null },
  ],
} as unknown as FunctionInfo

const attr = (args: TemplateAttr["args"]): TemplateAttr => ({ package: "@preview/ieee:1.0.0", items: [], name: "ieee", args })

test("content is wrapped and unwrapped, and brackets that don't pair are escaped", () => {
  expect(unwrapContent("[My *title*]")).toBe("My *title*")
  expect(unwrapContent("[a] [b]")).toBeUndefined()
  expect(unwrapContent('"text"')).toBeUndefined()
  expect(wrapContent("My *title*")).toBe("[My *title*]")
  expect(wrapContent("a ] b")).toBe("[a \\] b]")
  expect(unwrapContent(wrapContent("x [ y"))).toBe("x \\[ y")
})

test("the form shows the named parameters and starts text fields as markup and others as code", () => {
  const form = formFor(attr([{ name: "title", value: "[Hi]" }, { name: "paper-size", value: '"a5"' }]), signature)
  expect(form.fields.map((f) => [f.name, f.mode])).toEqual([
    ["title", "text"],
    ["paper-size", "code"],
  ])
  expect(form.values).toEqual({ title: "Hi", "paper-size": '"a5"' })
  const empty = formFor(attr([]), signature)
  expect(empty.values).toEqual({ title: "", "paper-size": "" })
  expect(empty.fields[0]?.shownDefault).toBe("Untitled")
  expect(empty.fields[1]?.shownDefault).toBe('"a4"')
})

test("saving the form keeps untouched arguments, rewrites changed ones and drops cleared ones", () => {
  const template = attr([{ name: "title", value: "[Hi]", comments: ["// keep"] }, { name: "paper-size", value: '"a5"' }, { name: "other", value: "1" }])
  const { fields, values } = formFor(template, signature)
  values.title = "Hello *there*"
  values["paper-size"] = ""
  expect(argsFromValues(template, fields, values)).toEqual([
    { name: "title", value: "[Hello *there*]", comments: ["// keep"] },
    { name: "other", value: "1" },
  ])
  expect(templateArgsFromForm([], [["paper-size", '"a4"'], ["title", ""]])).toEqual([{ name: "paper-size", value: '"a4"' }])
})

test("the template header reads as the rule it writes", () => {
  expect(templateShowLabel(attr([]))).toBe("#show: ieee.with(..)")
  expect(templateShowLabel({ ...attr([]), module: "m" })).toBe("#show: m.ieee.with(..)")
  expect(templateShowLabel({ ...attr([]), closure: { param: "doc", at: 0 } })).toBe("#show: doc => ieee(..)")
})

test("Mycel's default template has a form of its own with its parameters as named ones", () => {
  const form = formFor(defaultTemplateAttr(null), defaultTemplateSignature)
  expect(form.fields.length).toBe(defaultTemplateSignature.params.filter((p) => p.kind === "named").length)
  expect(form.fields.some((f) => f.name === "paper")).toBe(true)
})

test("a plugin is named by scope, name and version", () => {
  expect(PLUGIN_SPEC.test("@mycel/kanban:0.1.0")).toBe(true)
  expect(PLUGIN_SPEC.test("@mycel/kanban")).toBe(false)
  expect(PLUGIN_SPEC.test("kanban:0.1.0")).toBe(false)
})

test("a starter's page is titled by its starter's name when there are several, else by its package", () => {
  const one = { entrypoint: "main.typ", source: "", files: [], starters: [] }
  expect(templateTitle(one, "@preview/charged-ieee:0.4.1")).toBe("charged-ieee")
  expect(templateTitle(one, "@local/thesis:0.1.0")).toBe("thesis")
  expect(templateTitle(one, "not a spec")).toBe("Untitled")
  const many = {
    entrypoint: "report.typ",
    source: "",
    files: [],
    starters: [
      { name: "Thesis", entrypoint: "thesis.typ", thumbnail: null },
      { name: "Long report", entrypoint: "report.typ", thumbnail: null },
    ],
  }
  expect(templateTitle(many, "@preview/multi:1.0.0")).toBe("Long report")
})

test("a starter's files go to the page except one named main.typ", () => {
  const data = new Uint8Array([1])
  const starter = { entrypoint: "main.typ", source: "", starters: [], files: [{ path: "refs.bib", data }, { path: "main.typ", data }, { path: "img/a.png", data }] }
  expect(templateFiles(starter).map((f) => f.path)).toEqual(["refs.bib", "img/a.png"])
})
