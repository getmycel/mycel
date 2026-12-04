/**
 * Writes `latest.json`, the manifest the desktop app's updater reads
 * (`tauri-plugin-updater`, endpoint in `tauri.conf.json` `plugins.updater`),
 * from a folder of release bundles and their `.sig` files.
 *
 *   bun scripts/updater-manifest.ts <bundles dir> <tag> <owner/repo> > latest.json
 *
 * Each signed bundle becomes one `{os}-{arch}-{installer}` entry, the key the
 * updater looks up first for the bundle the user installed (AppImage, deb, rpm,
 * msi, NSIS, macOS app). URLs point at the release's assets on GitHub.
 *
 * The version is `tauri.conf.json`'s: `tauri build` signs it into every
 * signature and the app (`requireSignedVersion`) rejects a manifest announcing
 * another, so a tag that differs from it is an error here.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [dir, tag, repo] = process.argv.slice(2);
if (!dir || !tag || !repo) {
  console.error("usage: bun scripts/updater-manifest.ts <bundles dir> <tag> <owner/repo>");
  process.exit(2);
}

const conf = JSON.parse(readFileSync(join(import.meta.dir, "../apps/desktop-mobile/src-tauri/tauri.conf.json"), "utf8"));
const version: string = conf.version;
if (tag.replace(/^v/, "") !== version) {
  console.error(`tag ${tag} doesn't match tauri.conf.json version ${version}`);
  process.exit(1);
}

/** The updater's arch names (`updater_arch` in the plugin) from the ones in bundle file names. */
const ARCH: Record<string, string> = { amd64: "x86_64", x64: "x86_64", x86_64: "x86_64", aarch64: "aarch64", arm64: "aarch64" };

/** `{os}-{arch}-{installer}` for a bundle file name, or undefined for files the updater doesn't install. */
function platformKey(name: string): string | undefined {
  const rules: [RegExp, string, string][] = [
    [/_(amd64|aarch64)\.AppImage$/, "linux", "appimage"],
    [/_(amd64|arm64)\.deb$/, "linux", "deb"],
    [/\.(x86_64|aarch64)\.rpm$/, "linux", "rpm"],
    [/_(x64|arm64)_[^_]+\.msi$/, "windows", "msi"],
    [/_(x64|arm64)-setup\.exe$/, "windows", "nsis"],
    // Renamed by the release workflow from `Mycel.app.tar.gz` (the same name for both Macs).
    [/_darwin-(x86_64|aarch64)\.app\.tar\.gz$/, "darwin", "app"],
  ];
  for (const [pattern, os, installer] of rules) {
    const arch = pattern.exec(name)?.[1];
    if (arch) return `${os}-${ARCH[arch]}-${installer}`;
  }
  return undefined;
}

const files = new Set(readdirSync(dir));
const platforms: Record<string, { signature: string; url: string }> = {};
for (const name of [...files].sort()) {
  const key = platformKey(name);
  if (!key) continue;
  if (!files.has(`${name}.sig`)) {
    console.error(`${name} has no ${name}.sig: was it built with the updater key?`);
    process.exit(1);
  }
  if (platforms[key]) {
    console.error(`two bundles for ${key}: ${name} and ${platforms[key].url}`);
    process.exit(1);
  }
  platforms[key] = {
    signature: readFileSync(join(dir, `${name}.sig`), "utf8").trim(),
    url: `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`,
  };
}
if (Object.keys(platforms).length === 0) {
  console.error(`no updater bundles in ${dir}`);
  process.exit(1);
}

const manifest = {
  version,
  notes: `See https://github.com/${repo}/releases/tag/${tag}`,
  pub_date: new Date().toISOString(),
  platforms,
};
console.log(JSON.stringify(manifest, null, 2));
