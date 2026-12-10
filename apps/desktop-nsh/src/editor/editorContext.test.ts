import { expect, test } from "nsh/test"
import { contextOf, openEditorContext } from "./editorContext"

const viewOf = (options: Record<string, unknown>) => ({ extension: { options } })

test("a node view finds its editor's context by the id in its options, until the editor closes it", () => {
  const one = openEditorContext()
  const two = openEditorContext()
  expect(one.id === two.id).toBe(false)
  expect(contextOf(viewOf({ editorId: one.id })) === one.context).toBe(true)
  expect(contextOf(viewOf({ editorId: two.id })) === two.context).toBe(true)
  expect(contextOf(viewOf({}))).toBe(undefined)
  one.close()
  expect(contextOf(viewOf({ editorId: one.id }))).toBe(undefined)
  two.close()
})
