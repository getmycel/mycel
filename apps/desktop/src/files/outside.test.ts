import { expect, test } from "nsh/test"
import { isOpenable, typArguments } from "./outside"

test("only .typ and .mycel files open from outside, whatever their case", () => {
  expect(isOpenable("/home/a/notes.typ")).toBe(true)
  expect(isOpenable("C:\\docs\\Report.MYCEL")).toBe(true)
  expect(isOpenable("/home/a/notes.txt")).toBe(false)
  expect(isOpenable("/home/a/.typ")).toBe(false)
  expect(isOpenable("typ")).toBe(false)
})

test("a launch's arguments give its .typ and .mycel files from the folder it started in, flags skipped", () => {
  const args = ["--flag", "a.typ", "sub/b.mycel", "notes.txt", "/abs/c.typ", "-x.typ"]
  expect(typArguments(args, "/work")).toEqual(["/work/a.typ", "/work/sub/b.mycel", "/abs/c.typ"])
})

test("a folder given with a trailing separator, or a Windows one, joins cleanly", () => {
  expect(typArguments(["a.typ"], "/work/")).toEqual(["/work/a.typ"])
  expect(typArguments(["a.typ", "D:\\x\\b.typ"], "C:\\work")).toEqual(["C:\\work\\a.typ", "D:\\x\\b.typ"])
})
