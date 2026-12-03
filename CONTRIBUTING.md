# Contributing to Mycel

Thanks for helping out! Mycel is a self-hosted, Typst-native workspace.

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on the approach.
- Read [`AGENTS.md`](AGENTS.md): it describes the project layout, conventions
  and every build and test command. [`docs/PLAN.md`](docs/PLAN.md) has the design.

## Development

Rust (workspace in `crates/`) and Bun (packages in `packages/` and `apps/`) are required.

```sh
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
bun install
bun run build:wasm && bun run fonts
bun run test
bun run dev
```

Use Bun, not npm, pnpm or yarn.

## Pull requests

- Keep commits atomic and logically separated.
- CI (clippy, tests, the web build and e2e) must pass.
- Fill in the pull request template's checklist.
- Typst output must stay portable: a `.typ` exported by Mycel must compile with the
  plain `typst` CLI, unless it imports `@mycel/sdk`.

## Licensing

Mycel is licensed under [AGPL-3.0-or-later](LICENSE). The Typst SDK and examples are
under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE); see the README for which
files. By submitting a contribution you agree it is licensed under the same terms
as the files it changes.

## Security

Please report vulnerabilities privately; see [`SECURITY.md`](SECURITY.md).
