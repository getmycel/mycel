// Mycel's native API: everything the UI asks of Rust (`mycel-native`) and of
// the platform, in one typed facade, so the UI never imports `mycel-native`
// itself. Import a module by its area (`import * as engine from "../native/engine"`)
// or names from here.
//
// Conventions every UI lane can rely on:
//
// - Async: every call that touches disk, the network, the compiler or the
//   workspace returns a Promise, even where Rust answers synchronously today,
//   so Rust can move work off the thread without changing a caller. Pure
//   helpers (`parseBlocks`, `childrenOf`, `blockAt`, …) are
//   synchronous.
// - Stubs: what Rust doesn't do yet gives a `NotNative` error (`isNotNative`
//   tells it apart). Async ones reject, never throw; sync ones (listener
//   registration) throw. NATIVE_TODO.md lists each and what Rust must add.
// - Engines: an `EngineId` (a number) is the first parameter of each engine
//   call; Rust makes an engine on first use. Ids 1 (the open file) and 2 (the
//   open page) are the shell's; new panes take `allocateEngineId()`.
// - Blocks cross as `BlockJson` (the editor's document as a JSON string, what
//   `Editor.vue` emits and Rust reads); `parseBlocks` / `stringifyBlocks`
//   convert when a lane needs the object.
// - Bytes are `Uint8Array`. Pages and crops are PNG `data:` URIs drawn at a
//   pixel width the caller gives; rectangles and jumps are in Typst points.
// - Change notifications: `on…(listener)` / `watch…(…, listener)` return a
//   function that stops listening, as `Files.on` does.
// - Files are keyed by absolute path (only paths Rust opened are accepted);
//   pages by id. An opened file can be a page linked to its path
//   (`linkOpened`, `linkOf`, `pageOfPath`, `openedPages`), as main's `link_*`.
// - No module does anything when imported: no storage reads, no native calls.
export * from "./not-native"
export * from "./engine"
export * from "./files"
export * from "./workspace"
export * from "./project"
export * from "./library"
export * from "./app"
export * from "./sync"
