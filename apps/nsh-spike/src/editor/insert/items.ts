// Block menu items for calls: a template's functions (`#theorem[]`, which also
// import the function) and plugin commands (an import and a call as raw
// Typst). From `core/packages/editor/src/slash.ts`: `templateFunctionItem`,
// `pluginCommandItem`, `pluginCallSource`.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { chain, deleteRange, insertContent, setTextSelection, wrapIn } from "nsh/base"
import type { FunctionInfo, PluginCommand } from "../../native/engine"
import { setDocAttr } from "../frontmatter/docAttr"
import { templateCallee, templateOf, templateWithImport } from "../frontmatter/template"
import type { SlashItem } from "../slash"

/** A Typst value for a command argument of `type`, starting from its placeholder. */
function argValue(type: string, placeholder: string | null): string {
  switch (type) {
    case "number":
      return placeholder && Number.isFinite(Number(placeholder)) ? placeholder : "0"
    case "bool":
      return placeholder === "true" ? "true" : "false"
    case "content":
      return `[${placeholder ?? ""}]`
    default:
      return JSON.stringify(placeholder ?? "")
  }
}

/**
 * The Typst a plugin command inserts: the import of its function from the
 * plugin's package and a call with the command's arguments, e.g.
 * `#import "@mycel/github-card:0.1.0": repo-card` then `#repo-card("typst/typst")`.
 */
export function pluginCallSource(spec: string, command: PluginCommand): string {
  const args = command.args.map((a) => (a.positional ? "" : `${a.name}: `) + argValue(a.type, a.placeholder))
  return `#import "${spec}": ${command.call}\n#${command.call}(${args.join(", ")})`
}

/** A block menu item for a plugin command: a raw Typst block with the import and the call, so it renders at once. */
export function pluginCommandItem(spec: string, command: PluginCommand): SlashItem {
  return {
    id: `plugin:${spec}:${command.name}`,
    label: command.label,
    hint: "plugin",
    keywords: `plugin ${command.name} ${command.call} ${(command.description ?? "").slice(0, 80)}`,
    run: (editor, range) => {
      editor.run(chain([deleteRange(range), insertContent({ type: "rawTypst", attrs: { source: pluginCallSource(spec, command) } })]))
    },
  }
}

/**
 * A block menu item for a call to a template function, e.g. `#theorem[...]`.
 * It adds the function to the template's import list so the call compiles
 * (through a module import, the call is `module.fn` instead). Functions taking
 * positional arguments get a content body.
 */
export function templateFunctionItem(fn: FunctionInfo, module?: string): SlashItem {
  const hasBody = fn.params.some((p) => p.kind !== "named")
  const callee = templateCallee({ module, name: fn.name })
  const summary = fn.docs?.split("\n")[0] ?? ""
  return {
    id: `fn:${callee}`,
    label: `#${callee}`,
    hint: "template",
    keywords: `function template ${summary.slice(0, 80)}`,
    run: (editor, range) => {
      const template = templateOf(editor.getJSON())
      const updated = template && templateWithImport(template, fn.name)
      if (updated) setDocAttr(editor, "template", updated)
      // A body wraps the emptied paragraph (inserting a block with a paragraph in it would
      // only open into the paragraph there); a call without one is an atom.
      const attrs = { name: callee, args: [], hasBody }
      editor.run(chain([setTextSelection(range.from), deleteRange(range), hasBody ? wrapIn("functionBlock", attrs) : insertContent({ type: "functionCall", attrs })]))
    },
  }
}
