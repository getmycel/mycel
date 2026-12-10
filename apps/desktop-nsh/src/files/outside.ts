// Files opened from outside the app: double-clicked in the file manager, given
// on the command line (`mycel notes.typ`), or handed over by a second launch
// (`nsh.json`'s `singleInstance`). Main's `file_take_opened`, `typ_arguments`
// and `open_from_outside`.
//
// `Application.on("openFiles")` hears the files the system opens the app with
// (those that launched it included; the paths are absolute). A second launch
// reaches `Application.on("secondInstance")` with its arguments as given and
// the folder it started in, which `typArguments` turns into paths.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.
import { cleanup } from "nsh"
import { Application, currentWindow, type WindowRef } from "nsh/desktop"
import { onOpenFiles } from "../native/files"

/** The extensions Mycel opens from outside, lowercase and with the dot. */
export const OPENABLE = [".typ", ".mycel"] as const

/** Whether `path` names a file Mycel opens (`.typ` or `.mycel`, any case). */
export function isOpenable(path: string): boolean {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1).toLowerCase()
  return OPENABLE.some((extension) => name.length > extension.length && name.endsWith(extension))
}

/** `path` joined onto `cwd` unless it is absolute (a drive or a leading slash). */
function resolvePath(cwd: string, path: string): string {
  if (path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\")) return path
  const separator = cwd.includes("\\") && !cwd.includes("/") ? "\\" : "/"
  return cwd.endsWith(separator) ? cwd + path : cwd + separator + path
}

/** The `.typ` and `.mycel` files among a launch's arguments, as paths (relative ones from `cwd`); flags are skipped. */
export function typArguments(args: readonly string[], cwd: string): string[] {
  return args.filter((arg) => !arg.startsWith("-") && isOpenable(arg)).map((arg) => resolvePath(cwd, arg))
}

/** The window this component renders in (`currentWindow()` reads it only while rendering), `null` where there is none. */
function ownWindow(): WindowRef | null {
  try {
    return currentWindow()
  } catch (error) {
    console.warn(`couldn't find the window to raise: ${String(error)}`)
    return null
  }
}

/**
 * Calls `open` with each file the system or a second launch hands the app, in
 * turn (one failing doesn't stop the rest; `failed` hears it). A second launch
 * raises the window even with no file. Call in the component of the window; it
 * stops with it. Returns the function that stops it earlier.
 */
export function useOpenFromOutside(
  open: (path: string) => Promise<unknown>,
  failed: (path: string, error: unknown) => void = (path, error) => console.warn(`couldn't open ${path}: ${String(error)}`),
): () => void {
  const win = ownWindow()
  let queue: Promise<void> = Promise.resolve()
  const handOver = (paths: readonly string[]) => {
    for (const path of paths) {
      queue = queue.then(() => open(path).then(() => undefined, (error: unknown) => failed(path, error)))
    }
  }
  const stops: (() => void)[] = [onOpenFiles((paths) => handOver(paths.filter(isOpenable)))]
  try {
    stops.push(
      Application.on("secondInstance", ({ args, cwd }) => {
        win?.focus()
        handOver(typArguments(args, cwd))
      }),
    )
  } catch (error) {
    console.warn(`a second launch can't hand over its files: ${String(error)}`)
  }
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    for (const s of stops) s()
  }
  cleanup(stop)
  return stop
}
