# Mycel desktop (NSH)

Mycel's editor as a [Native Shell](https://github.com/longbridge/nsh) app, with its screens written as Vue single-file components through [nsh-vue](https://github.com/Snoozyman/nsh-vue). NSH draws native views, so there is no WebView; `App.tsx` stays the entry.

Each `X.vue` compiles into `.nsh-vue/out/` at the same path (`nsh-vue.json`), which NSH builds as ordinary TSX; TSX code imports the components from `#components`. The compiled files are not committed.

## Setup

- nsh 0.9.0 (`nsh --version`): the release archive from `https://github.com/longbridge/nsh/releases/download/v0.9.0/nsh-<os>-<arch>.tar.gz`, or `curl -fsSL https://nsh.dev/install.sh | NSH_VERSION=v0.9.0 sh`.
- The nsh-vue compiler, 0.1.4: `cargo install --locked --git https://github.com/Snoozyman/nsh-vue --tag v0.1.4 nsh-vue`.
- Rust, and on Linux GTK 4.14+ with its development packages (`libgtk-4-dev libpango1.0-dev libwebkitgtk-6.0-dev libfontconfig1-dev`). The `core/` submodule must be checked out (`git submodule update --init`): `ext/mycel-native` builds `mycel-world` and `mycel-doc-model` from it.

CI pins the same versions (`.github/workflows/ci.yml`, job "NSH app (check + tests)").

## Commands

Run them in `apps/desktop-nsh`. Wrap each in `../../scripts/build-lock.sh` when other builds may run (one heavy build at a time on the dev machine):

```sh
nsh-vue dev     # the app, with hot reload; a saved .vue file reloads it
nsh-vue check   # compile, then type-check, errors at their .vue lines
nsh-vue test    # App.test.tsx and the other tests, headless
```

## The app's identity

`nsh.json` holds it: name Mycel, id `dev.getmycel.mycelnsh`, version, the icon (`icon.png`, copied from the Tauri app's), the 1280x800 window, the capabilities, the file types and `singleInstance`.

- The id is the app's own, so its data lives apart from the Tauri app's (`~/.local/share/dev.getmycel.mycelnsh` on Linux). On Linux it is also the GApplication id, the desktop entry's name and its `StartupWMClass`.
- **Version**: `version` in `nsh.json` is the one source. Raise `build` with it.
- **Capabilities** are enforced, in development too. Typst `request()`s and the Universe packages go through NSH's `fetch`, so `network.hosts` is `*` (the user approves hosts per workspace, in Mycel). Also granted: `picker`, `clipboard`, `application` (menu, quit), `windows`, `openUrl` (http, https, mailto). A new feature that needs another (`share`, `notifications`...) adds it there.
- **Files opened from outside**: `fileTypes` declares `.typ` (`text/vnd.typst`) and `.mycel` (`application/vnd.mycel+zip`), so the desktop entry's `Exec` is `Mycel %U` and the app shows in Open With. `src/files/outside.ts` hears the files the system opens it with (`Application.on("openFiles")`) and a second launch's arguments (`secondInstance`; with `singleInstance` a second `Mycel file.typ` hands its files to the running window and exits), raises the window, and opens each through `files.openPath` (a stub until lane R, see PARITY) and then `store.openFile`.

## Packaging

`nsh-vue package` compiles the .vue files, then runs `nsh package`. Output goes to `.nsh/out/`. The first Linux build compiles the Rust runner in release mode (about 5 minutes); the other formats reuse it.

Run `bun run fonts` at the repository's root first: the package ships Mycel's font store (Inter for the default template, TeX Gyre and the other families templates name; 37 MB) from `apps/web/public/fonts/store`, as plain files under `nsh/assets/@mycel-native/fonts/store/` (`ext/mycel-native/build.rs`; desktop and iOS packages, not Android's, whose bundled files aren't plain files). Without it the package has no store and documents fall back to the system's fonts; `MYCEL_REQUIRE_FONT_STORE=1` (the release workflow) makes that a build error.

```sh
nsh-vue package --target linux                    # Mycel/ and Mycel.tar.gz, plus Mycel-<version>-linux-<arch>.tar.gz (the update archive)
APPIMAGE_EXTRACT_AND_RUN=1 nsh-vue package --target linux --format appimage   # Mycel-x86_64.AppImage (needs appimagetool on PATH)
nsh-vue package --target linux --format deb       # mycel_<version>_amd64.deb
nsh-vue package --target linux --format rpm       # mycel-<version>-1.x86_64.rpm
nsh-vue package --target linux --format flatpak   # flatpak/dev.getmycel.mycelnsh.yml; the .flatpak needs flatpak-builder
```

Checked on Arch Linux: AppImage, deb, rpm and the update archive build, and the runner starts (a window with the workspace, `dev.getmycel.mycelnsh` on the session bus, a second launch exits at once). The deb and rpm depend on GTK 4 and WebKitGTK 6.0. Not built here: the `.flatpak` bundle (no `flatpak-builder`).

Each desktop packages only on itself; none of this was run on Windows or macOS:

- **Windows** (on Windows, with Inno Setup for the installer): `nsh-vue package --target windows` writes the directory, a `.zip` (the update archive) and `Mycel-setup.exe`. Unsigned installers trigger SmartScreen; `--sign` takes a `.pfx` for MSIX.
- **macOS** (on a Mac): `nsh-vue package --target macos` writes an ad hoc signed `Mycel.app`. To distribute, sign with a Developer ID (`--sign "Developer ID Application: ..."`), notarize, and archive the `.app` again as `Mycel-<version>-macos-<arch>.tar.gz` before `nsh update-manifest`.

What `nsh package` cannot do yet, and Main's Tauri bundle did: ship `application/vnd.mycel+zip` as a MIME type (`linux/mycel-mime.xml`; shared-mime-info only has `text/vnd.typst`, so a `.mycel` file is matched to the app only where the Tauri app's package, or that XML in `/usr/share/mime/packages/`, is installed) and the `.mycel` thumbnailer.

## Updates

The app updates itself with `nsh/updater` (`src/native/app.ts`, `src/dialogs/updates.ts`), from its own feed, not the Tauri app's `latest.json`:

```
https://github.com/getmycel/mycel/releases/download/nsh-channel/latest.json   (and latest.json.sig beside it)
```

`updater` in `nsh.json` names that URL and the public key. The signing key is `~/.nsh/mycel-nsh.secret` on the maintainer's machine (made with `nsh keygen ~/.nsh/mycel-nsh`; it has no password). Never commit it; its content goes to the repo secret `NSH_UPDATE_KEY`. Losing it means installed apps can never update again.

`checkForUpdate` returns `null` in a development run (`nsh run`, `nsh test`); in a packaged app it reads the feed. Checked with a local feed: an app packaged at 0.1.0 with the feed URL on `http://127.0.0.1` fetched `latest.json` and `latest.json.sig`, verified them and showed "Mycel 0.1.1 is available." with "Update and restart". Download, install and restart were not exercised.

## Release

`.github/workflows/nsh-release.yml`, on a tag `nsh-v<version>` (the version of `nsh.json`):

1. The `linux` job builds the AppImage, deb, rpm and the update archive; `macos` and `windows` are TODO (`if: false`).
2. The `manifest` job signs `latest.json` with `NSH_UPDATE_KEY`, with the archives' URLs under the release's own download folder.
3. Everything lands in a **draft prerelease**. The workflow never publishes.
4. After publishing that release by hand (keep it a prerelease: do not set it as the latest release), run the workflow by hand with `promote` set to the tag. It copies `latest.json` and its signature to the `nsh-channel` release, which installed apps read.

Why a prerelease and a channel release: the Tauri app reads `releases/latest/download/latest.json`, and GitHub's "latest" is the newest published release that is not a prerelease. An NSH release published as "latest" would make that URL 404 for every installed Tauri app. And `nsh/updater` wants `latest.json` and `latest.json.sig` side by side, so the feed cannot be a differently named asset of a version release.

Cutover from the Tauri app (an update that moves installs to the NSH app) comes after parity, not now.
