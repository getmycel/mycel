// A pane's compile pipeline with a fake engine: compiled after a pause in the
// typing, only the newest request counting, the last pages that compiled kept
// while a later version fails, "Compiling…" once a compile has taken a while,
// and nothing compiled for a preview that has no width.
import { expect, test } from "nsh/test"
import { HIDDEN_PIXELS, IDLE_COMPILE_DELAY, compileAsk, createCompile, missingFonts } from "./compile"
import { details, fakePort, sleep } from "./fake"
import type { Compiled } from "./port"

const make = (over = {}, port = fakePort()) => ({
  ...port,
  compile: createCompile({ engine: () => 7, port: () => port.port, delay: 10, compilingAfter: 30, ...over }),
})

test("typing compiles once, after a pause, with the newest source", async () => {
  const { compile, calls } = make()
  compile.request("a", 600)
  compile.request("ab", 600)
  compile.request("abc", 600)
  expect(calls).toEqual([])
  await sleep(60)
  expect(calls).toEqual(["compile 7 abc 600"])
  expect(compile.pages.value).toEqual(["page:abc@600"])
  expect(compile.settled.value).toBe(true)
  compile.dispose()
})

test("a preview with no width compiles nothing until it has one", async () => {
  const { compile, calls } = make()
  compile.request("hello", 0)
  await sleep(40)
  expect(calls).toEqual([])
  expect(compile.settled.value).toBe(false)
  compile.request("hello", 500)
  await sleep(40)
  expect(calls).toEqual(["compile 7 hello 500"])
  compile.dispose()
})

test("a failed compile keeps the last pages and lists its errors", async () => {
  let fail = false
  const { compile } = make(
    {},
    fakePort({
      async compile(_id, source, width): Promise<Compiled> {
        return fail
          ? { ok: false, pages: [], problems: [{ error: true, message: "unknown variable", file: "/doc.typ", start: 9, end: 12 }], blocked: [] }
          : { ok: true, pages: [`page:${source}@${width}`], problems: [], blocked: [] }
      },
    }),
  )
  compile.request("good", 600)
  await sleep(40)
  expect(compile.stale.value).toBe(false)

  fail = true
  compile.request("bad", 600)
  await sleep(40)
  expect(compile.pages.value).toEqual(["page:good@600"])
  expect(compile.stale.value).toBe(true)
  expect(compile.errors.value.map((e) => e.message)).toEqual(["unknown variable"])
  expect(compile.errors.value[0]?.start).toBe(9)

  fail = false
  compile.request("fixed", 600)
  await sleep(40)
  expect(compile.stale.value).toBe(false)
  expect(compile.errors.value).toEqual([])
  expect(compile.pages.value).toEqual(["page:fixed@600"])
  expect(compile.previous.value).toEqual(["page:good@600"])
  compile.dispose()
})

test("Compiling… shows only once a compile has taken a while", async () => {
  const { compile } = make(
    {},
    fakePort({
      async compile(_id, source, width): Promise<Compiled> {
        await sleep(source === "slow" ? 80 : 0)
        return { ok: true, pages: [`${source}@${width}`], problems: [], blocked: [] }
      },
    }),
  )
  compile.request("quick", 600)
  await sleep(30)
  expect(compile.compiling.value).toBe(false)

  compile.request("slow", 600)
  await sleep(20)
  expect(compile.compiling.value).toBe(false)
  await sleep(40)
  expect(compile.compiling.value).toBe(true)
  await sleep(80)
  expect(compile.compiling.value).toBe(false)
  expect(compile.pages.value).toEqual(["slow@600"])
  compile.dispose()
})

test("an older compile that finishes late doesn't replace a newer one", async () => {
  const { compile } = make(
    {},
    fakePort({
      async compile(_id, source, width): Promise<Compiled> {
        await sleep(source === "old" ? 60 : 0)
        return { ok: true, pages: [`${source}@${width}`], problems: [], blocked: [] }
      },
    }),
  )
  compile.request("old", 600)
  await sleep(20)
  compile.request("new", 600)
  await sleep(120)
  expect(compile.pages.value).toEqual(["new@600"])
  compile.dispose()
})

test("the files the last compile read say what is used, unknown while it had errors", async () => {
  let ok = true
  const { compile } = make(
    {},
    fakePort({
      async compile(): Promise<Compiled> {
        return ok
          ? { ok: true, pages: ["p"], problems: [], blocked: [] }
          : { ok: false, pages: [], problems: [{ error: true, message: "x" }], blocked: [] }
      },
      async details() {
        return details({ filesRead: ["a.png"], includes: ["ch1.typ"] })
      },
    }),
  )
  compile.request("s", 600)
  await sleep(40)
  expect([...(compile.used.value ?? [])]).toEqual(["a.png"])
  expect(compile.details.value?.includes).toEqual(["ch1.typ"])

  ok = false
  compile.request("t", 600)
  await sleep(40)
  expect(compile.used.value).toBe(null)
  compile.dispose()
})

test("an engine that throws is reported, and the pages stay", async () => {
  let boom = false
  const { compile } = make(
    {},
    fakePort({
      async compile(): Promise<Compiled> {
        if (boom) throw new Error("engine gone")
        return { ok: true, pages: ["p"], problems: [], blocked: [] }
      },
    }),
  )
  compile.request("s", 600)
  await sleep(40)
  boom = true
  compile.request("t", 600)
  await sleep(40)
  expect(compile.failure.value?.includes("engine gone")).toBe(true)
  expect(compile.pages.value).toEqual(["p"])
  compile.dispose()
})

test("the fonts a compile couldn't find are named, once each", () => {
  expect(missingFonts(["@preview/x:1.0.0", "font Inter", "font Inter", "font  Lora ", "https://example.com/a"])).toEqual(["Inter", "Lora"])
  expect(missingFonts([])).toEqual([])
})

test("the page's default-template options go to the engine beside its Typst", async () => {
  const seen: unknown[] = []
  const port = fakePort({
    async compile(_id, source, width, defaultArgs): Promise<Compiled> {
      seen.push(defaultArgs)
      return { ok: true, pages: [`page:${source}@${width}`], problems: [], blocked: [] }
    },
  })
  const { compile } = make({}, port)
  const args = [{ name: "paper", value: '"a5"' }]
  compile.request("= Hi", 500, undefined, args)
  await sleep(40)
  compile.request("= Hi", 500)
  await sleep(40)
  expect(seen).toEqual([args, null])
  compile.dispose()
})

test("a hidden preview still compiles, at the width it was shown at, after a longer pause", () => {
  expect(compileAsk(true, 900, 0, false)).toEqual({ width: 900, wait: undefined })
  expect(compileAsk(false, 0, 900, false)).toEqual({ width: 900, wait: IDLE_COMPILE_DELAY })
  expect(compileAsk(false, 0, 0, false)).toEqual({ width: HIDDEN_PIXELS, wait: IDLE_COMPILE_DELAY })
  // The source editor shows no rendered blocks: it compiles as typed.
  expect(compileAsk(false, 0, 900, true)).toEqual({ width: 900, wait: undefined })
})
