// The rail side preference: left unless right was stored.
import { expect, test } from "nsh/test"
import { parseRailSide } from "./prefs"

test("the rail is on the left unless right was stored", () => {
  expect(parseRailSide(null)).toBe("left")
  expect(parseRailSide("right")).toBe("right")
  expect(parseRailSide("left")).toBe("left")
  expect(parseRailSide("sideways")).toBe("left")
})
