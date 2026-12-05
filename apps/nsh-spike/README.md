# NSH spike

Mycel's editor as a [Native Shell](https://github.com/longbridge/nsh) app, with its screens written as Vue single-file components through [nsh-vue](https://github.com/Snoozyman/nsh-vue). NSH draws native views, so there is no WebView; `App.tsx` stays the entry.

Each `X.vue` compiles to an `X.tsx` beside it, which NSH builds as ordinary TSX. The compiled files are not committed.

## Setup

- nsh 0.8 or later (`nsh --version`).
- The nsh-vue compiler: `cargo install --git https://github.com/Snoozyman/nsh-vue --tag v0.1.2 nsh-vue`.

## Commands

Run them in `apps/nsh-spike`:

```sh
nsh-vue dev     # the app, with hot reload; a saved .vue file reloads it
nsh-vue check   # compile, then type-check, errors at their .vue lines
nsh-vue test    # App.test.tsx, headless
```

nsh-vue compiles the .vue files, then runs the `nsh` on the path, or `$NSH`.
