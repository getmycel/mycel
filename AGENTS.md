# AGENTS.md

Guidance for AI coding agents (and humans) working on **Mycel**: a self-hosted,
Typst-native workspace (Notion alternative). This repository is the **desktop app**. The rest of
Mycel is in four other repositories of the `getmycel` org:

- `mycel-web`: the web app, its OpenCloud integration and the getmycel.dev landing page.
- `mycel-core` (MIT/Apache): the libraries, Rust and TypeScript.
- `mycel-plugins` (MIT/Apache): Mycel's own plugins, Typst packages with `[tool.mycel]`.
- `mycel-themes` (MIT): the colour themes.

The desktop app needs no Bun or Node: Cargo and nsh fetch everything it uses.

## Start here

1. Read `docs/PROGRESS.md`, the handoff log with the current status, next steps and gotchas.
   `docs/DEVLOG.md` has dated session notes and measurements (append there, not to `PLAN.md`).
2. Read `docs/PLAN.md` for the full design and milestones, if needed, and `docs/options/` for
   technology options already evaluated (don't re-research them).
3. At the end of a session (or when tokens/context run low), **update `docs/PROGRESS.md`** and add a dated `docs/DEVLOG.md` entry
   so the next session can resume without re-deriving anything.
4. **Keep the architecture overview current.** `docs/architecture/mycel-architecture.html` explains how
   the layers fit together, with diagrams and recipes for extending Mycel. It is published as a private
   page at https://claude.ai/artifact/Wox8mVEA6CVz32M65p3UNH. Whenever a change alters what it
   describes, update the file in the same session and republish it to that URL. For example: a new
   layer, crate or package; a new engine message or capability; a change to storage or to how the
   engine runs per platform; a new extension point.

## Token budget

Delegate mechanical, well-specified work to subagents running **Haiku** (`model: "haiku"`).
Keep design and tricky code on the main model.

- Good for Haiku:
  - Searching the cargo registry or docs for an API signature.
  - Running `cargo clippy`/`cargo test` and summarizing the failures.
  - Writing extra test cases from a clear spec.
  - Boilerplate such as docs and config files.
  - Availability checks.
- Keep on the main model:
  - Architecture decisions.
  - The serializer/importer logic.
  - Debugging non-obvious failures.
  - Anything touching security.
- Pipe noisy output through `grep`/`tail` instead of reading full logs, and read files by line range.

## Project shape

This repository is the AGPL desktop app:

- `apps/desktop`: Native Shell + nsh-vue (Vue single-file components compiled to native views),
  with the native engine in `ext/mycel-native`. Linux releases for now.
- `fonts/`: the font store's list and index; `scripts/fonts.sh` fills `fonts/store/` from CTAN
  (`fonts/README.md`).

What it takes from the other repositories, each pinned:

- **Core's crates**, cargo git dependencies of `ext/mycel-native` at a commit on core's `main`:
  `mycel-world` (the Typst `World` and `Engine`: compile → SVG pages, diagnostics, requests, PDF;
  the virtual `@mycel/sdk`), `mycel-doc-model` (the block model and its conversion to and from
  `.typ`) and `mycel-convert` (`.docx` and Markdown import). Core's TS packages and WASM engine
  are the web app's.
- **The plugins**, the `mycel-plugins` crate (a cargo git dependency), which builds every
  plugin version into the app.
- **The themes**, the `mycel-themes` package, an NSH dependency in `apps/desktop/nsh.json`
  (`import { THEME_FILES } from "mycel-themes"`).

### Changing core, plugins or themes

- The change goes to its own repository first, on a branch there, through its CI. Then move this
  repository's pin to the merged commit or tag: core's and the plugins' `rev` in
  `ext/mycel-native/Cargo.toml`, the themes' `version` in `nsh.json` (and `nsh.lock`). Merge the
  library's change before the app's.
- **To build the app against a local clone** before that, patch the git dependency in an
  untracked `.cargo/config.toml` at the repository's root (Cargo reads it from any folder under
  it; `.cargo/` is ignored). Absolute paths, since worktrees sit deeper than the main checkout:

  ```toml
  [patch."https://github.com/getmycel/mycel-core"]
  mycel-world = { path = "/home/you/dev/mycel-core/crates/typst-world" }
  mycel-doc-model = { path = "/home/you/dev/mycel-core/crates/doc-model" }
  mycel-convert = { path = "/home/you/dev/mycel-core/crates/convert" }

  [patch."https://github.com/getmycel/mycel-plugins"]
  mycel-plugins = { path = "/home/you/dev/mycel-plugins" }
  ```

  For a theme, point `nsh.json`'s `mycel-themes` at the clone with `"path"` for the time being.
  CI builds the pinned commits. While the patch is in place, `Cargo.lock` loses the pinned
  `source` lines: leave that change out of commits.
- **Core has one worktree for this.** The maintainer's checkout keeps the patch in place,
  pointing at `mycel-core-dev`, a worktree of core beside the `mycel-core` clone (which stays
  on `main`). Core work happens there: switch branches inside `mycel-core-dev` instead of
  adding core worktrees, so the app always builds against the branch it shows. One session
  works in it at a time.
- Each library repository has its own `AGENTS.md` or README; their Rust and Typst rules are the
  same as below.

The full architecture and milestones are in the planning doc. Key decisions:
- Server: Rust/axum + Postgres, with optional Valkey/Redis.
- Sync: Yjs/yrs.
- Frontend: Vue 3 + Tiptap.
- Desktop (and later mobile): Native Shell (NSH) with nsh-vue; the browser runs the Vue app.
- Auth: OIDC.
- Self-hosted first, with all data scoped by `workspace_id`.

## Conventions

### Rust
- **Follow the `rust-best-practices` skill** (Apollo GraphQL's Rust handbook) for all Rust
  code: load it before writing or reviewing Rust. In short:
  - Borrow instead of cloning. Take `&str` and `&[T]` parameters.
  - No `unwrap()` and no unjustified `expect()` in library code. Use
    `#[expect(lint, reason = "...")]` instead of `#[allow]`.
  - Library errors use `thiserror` enums. `anyhow` is only for binaries and examples.
  - Name tests by behaviour (`thing_should_do_x_when_y`).
  - Public items get `///` docs, with `# Errors` / `# Panics` sections where relevant.
- The app's one crate, `apps/desktop/ext/mycel-native`, is a workspace of its own (nsh builds it);
  clippy must be clean with `-D warnings`. The root `clippy.toml` allows unwrap/expect in tests.
  Core's crates keep their workspace lints in mycel-core's `Cargo.toml`.
- **Use the Rust LSP (rust-analyzer)** through the LSP tool for navigation, hover/types,
  references and symbol search before grepping the registry. Its index can lag right after
  an edit, so confirm with `cargo check`/`clippy` when it disagrees.
- Typst crates are pinned to **0.15.1**. Check their APIs in `~/.cargo/registry/src/*/typst-*-0.15.1`
  or via the LSP, not from memory: Typst's API changes between minor versions.
- Memory is limited on the dev machine, so build with `-j 6`.

### JavaScript / TypeScript
- No package manager here: nsh fetches the app's TS dependencies (`nsh.json`, `nsh.lock`) and
  runs its tests (`nsh-vue test`). Mycel's other repositories use **Bun**; never npm, pnpm or yarn.
- The desktop app's screens are Vue single-file components that nsh-vue compiles to NSH's TSX;
  NSH's own rules (the `nsh` and `nsh-design-guides` skills) apply, and the `vue-best-practices`
  skill where they agree.

### Typst
- Typst output must stay **portable**. A `.typ` exported by Mycel must compile with the plain
  `typst` CLI. The exception is documents that explicitly import `@mycel/sdk`.
- Inside a `#let` in markup, a method chain does not continue onto the next line. Wrap
  multi-line expressions in `{ ... }` or `( ... )`.

## Commands

```sh
scripts/fonts.sh                                             # the font store the app ships (fonts/store/), needs curl
(cd apps/desktop/ext/mycel-native && cargo clippy --all-targets -j 6 -- -D warnings)   # lint the desktop app's crate (must be clean)
(cd apps/desktop && nsh-vue check && nsh-vue test)          # the desktop app: types, its crate's cargo tests, its tests
MYCEL_REQUIRE_FONT_STORE=1 nsh-vue package --target linux --format deb   # in apps/desktop: the Linux package (.nsh/out/)
```

The libraries' commands (clippy, tests, the template gate) are in mycel-core's `AGENTS.md`.

## CI

`.github/workflows/ci.yml` runs on pull requests and pushes to `main`: a Rust job (clippy of the
desktop app's crate; core's and the plugins' own clippy and tests run in their repositories) and
an NSH job (`scripts/fonts.sh`, then `nsh-vue check` and `nsh-vue test`, the crate's cargo tests
included). A change to the commands above may need the same change there.

Other workflows: `release.yml` (a `v*` tag: draft release of the NSH desktop app, Linux for now,
with its signed `latest.json`), `triage.yml` and `claude.yml` (Claude on new issues and on
`@claude`, on the maintainer's quota; new labels go in `.github/triage/label.sh` and on GitHub),
and `outside-prs.yml` (closes pull requests from non-collaborators: code contributions aren't
accepted yet, see `CONTRIBUTING.md`).

## Git

- Remotes: `origin` is `git@github.com:getmycel/mycel.git` (GitHub org `getmycel`); the
  maintainer's checkout also has `home`, a private mirror. Push to both.
- Commit only when asked. Use atomic, logically separated commits.

### Parallel work in worktrees

Several sessions work at once, each in its own worktree under `.claude/worktrees/`.

- **One worktree, one branch, one session.** Name the worktree after its branch. Never
  `git checkout` or `git switch` inside a worktree: make another worktree for the other branch.
  The exception is core's `mycel-core-dev` (see "Changing core, plugins or themes").
  Start new work from a fresh `origin/main`, and run `scripts/fonts.sh` there (or copy
  `fonts/store/` from the main checkout). When the branch is merged, `cargo clean` there, then
  `git worktree remove` it and delete the branch.
- **Only the branch's owner rewrites its history.** While working, merge `origin/main` into the
  branch instead of rebasing. Rebase once, just before merging, and push with
  `--force-with-lease`. A branch someone else rebased is reset onto the remote, not merged.
- **Shared docs:** in `docs/PROGRESS.md` a branch edits only its own section under "Current
  status". `docs/DEVLOG.md` gets new dated entries at the end and nothing else. Republish the
  architecture page from `main`, after the merge.
- **One heavy build at a time.** The dev machine has 14 GB of memory: two `cargo` or WASM builds
  at once run it out, across all of Mycel's repositories. Run them through
  `scripts/build-lock.sh` (one machine-wide lock). Each worktree keeps its own `target/` (a shared one makes builds wait on
  each other and rebuild on every switch); sccache shares compiled dependencies between them.
  It shares them only through a wrapper: nsh runs cargo with `CARGO_TARGET_DIR` set to the
  worktree's own `target/`, and sccache counts every `CARGO_*` variable in its key, so no
  worktree hits another's cache. In the untracked `.cargo/config.toml`, set
  `[build] rustc-wrapper` to a script that runs `unset CARGO_TARGET_DIR` and then
  `exec sccache "$@"` (rustc doesn't read the variable). With it, a fresh worktree's
  `nsh-vue test` took 126 s instead of 299 s.
- **Merge in small pieces.** Merge a branch once CI passes and it has been tried by hand.
