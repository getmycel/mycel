## What and why

<!-- What does this change, and why? Link the issue it closes: "Closes #123". -->

## How it was tested

<!-- Commands run, platforms tried (web, desktop, Android, /embed, OpenCloud). -->

## Checklist

- [ ] `cargo clippy --workspace --all-targets -- -D warnings` is clean and `cargo test --workspace` passes
- [ ] `bun run test` passes (if the editor, engine or web app changed)
- [ ] `.typ` output still compiles with the plain `typst` CLI (unless it imports `@mycel/sdk`)
- [ ] `docs/PROGRESS.md` / `docs/DEVLOG.md` updated if this changes status or next steps
- [ ] `docs/architecture/mycel-architecture.html` updated if this changes layers, engine messages, storage or extension points
