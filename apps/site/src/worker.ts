/**
 * getmycel.dev's Worker: static assets, plus `/download/<platform>`, which
 * redirects to that platform's file in the latest published release.
 *
 * Release file names carry the version, so GitHub's `releases/latest/download/`
 * can't name them. The version comes from that release's `latest.json` (the
 * updater manifest, which skips drafts like the apps do), cached for a few
 * minutes. Anything unknown or failing goes to the releases page.
 */

const repo = "https://github.com/getmycel/mycel";

/** Each platform's file name, for a version. */
const files: Record<string, (v: string) => string> = {
  appimage: (v) => `Mycel_${v}_amd64.AppImage`,
  deb: (v) => `Mycel_${v}_amd64.deb`,
  rpm: (v) => `Mycel-${v}-1.x86_64.rpm`,
  "macos-arm64": (v) => `Mycel_${v}_aarch64.dmg`,
  "macos-x64": (v) => `Mycel_${v}_x64.dmg`,
  "windows-setup": (v) => `Mycel_${v}_x64-setup.exe`,
  "windows-msi": (v) => `Mycel_${v}_x64_en-US.msi`,
  android: (v) => `Mycel_${v}_android-arm64.apk`,
};

async function latestVersion(): Promise<string | undefined> {
  const response = await fetch(`${repo}/releases/latest/download/latest.json`, {
    cf: { cacheTtl: 300, cacheEverything: true },
  });
  if (!response.ok) return undefined;
  const { version } = (await response.json()) as { version?: unknown };
  return typeof version === "string" && /^\d+\.\d+\.\d+$/.test(version) ? version : undefined;
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location, "cache-control": "public, max-age=300" } });
}

export default {
  async fetch(request: Request, env: { ASSETS: Fetcher }): Promise<Response> {
    const { pathname } = new URL(request.url);
    const platform = pathname.match(/^\/download\/([a-z0-9-]+)$/)?.[1];
    if (!platform) return env.ASSETS.fetch(request);
    const file = files[platform];
    const version = file && (await latestVersion().catch(() => undefined));
    if (!file || !version) return redirect(`${repo}/releases/latest`);
    return redirect(`${repo}/releases/download/v${version}/${file(version)}`);
  },
};
