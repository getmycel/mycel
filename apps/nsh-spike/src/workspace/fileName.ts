// An open file's name as the header renames it (main's `AppHeader.vue`): the
// stem is edited, the extension stays.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.

/** `name` split at its last dot (a leading dot is part of the stem). */
export function fileNameParts(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf(".")
  return dot > 0 ? { stem: name.slice(0, dot), extension: name.slice(dot) } : { stem: name, extension: "" }
}

/** Why `stem` can't be a file's name, or "" when it can. */
export function fileNameProblem(stem: string): string {
  if (!stem) return "The name can't be empty"
  if (/[/\\]/.test(stem)) return "The name can't contain / or \\"
  if (stem === "." || stem === "..") return "Not a file name"
  return ""
}

/** The folder of `path` as the badge shows it ("/" for the root), "" for a bare name. */
export function folderOf(path: string): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"))
  return cut < 0 ? "" : path.slice(0, cut) || "/"
}
