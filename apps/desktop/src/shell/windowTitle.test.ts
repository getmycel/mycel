// The window's title as main's desktop app sets it.
import { expect, test } from "nsh/test"
import { windowTitle } from "./windowTitle"

test("the window is titled after the page shown, with a dot while unsaved, and Mycel alone with nothing shown", () => {
  expect(windowTitle("Notes", false)).toBe("Notes — Mycel")
  expect(windowTitle("thesis", true)).toBe("thesis • — Mycel")
  expect(windowTitle("", false)).toBe("Untitled — Mycel")
  expect(windowTitle(null, false)).toBe("Mycel")
})
