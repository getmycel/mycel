// A page's files as the rail lists them (`usePageFiles.ts`' `PageFileEntry`
// of the web app); the pages lane fills them from `listPageFiles`.

/** One of the open page's files. */
export interface PageFileEntry {
  path: string
  /** An editable text file or stored bytes. */
  kind: "source" | "asset"
  /** Identifies the content for caches: the asset key, or `source:<path>` for a source. */
  key: string
}
